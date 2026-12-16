/**
 * Everything between a WebAuthn passkey and a Soroban authorisation, with no
 * browser or network dependency, so the browser, the relay and the end-to-end
 * script all run the same code.
 *
 * The on-chain side is contracts/passkey-account: it checks that the passkey
 * signed `authenticatorData ‖ SHA-256(clientDataJSON)` and that the challenge
 * in `clientDataJSON` is the Soroban signature payload.
 */
import { Address, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { p256 } from "@noble/curves/p256";

/** What `navigator.credentials.get` hands back, signature still in DER. */
export interface Assertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  signature: Uint8Array;
}

/** Asks the passkey to sign a 32-byte challenge. */
export type Authenticator = (challenge: Uint8Array) => Promise<Assertion>;

/** Order of the P-256 group. */
const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** The uncompressed P-256 point (65 bytes) at the end of an SPKI-encoded key. */
export function publicKeyFromSpki(spki: Uint8Array): Uint8Array {
  const key = spki.slice(spki.length - 65);
  if (key.length !== 65 || key[0] !== 0x04) throw new Error("Not an uncompressed P-256 public key.");
  return key;
}

/**
 * The address a passkey account will have. The relay deploys every account
 * with salt = SHA-256(public key), so the address follows from the key alone
 * and nobody can claim it with a different one.
 */
export function accountAddress(deployer: string, publicKey: Uint8Array, networkPassphrase: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(networkPassphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt: accountSalt(publicKey),
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

export const accountSalt = (publicKey: Uint8Array): Buffer => hash(Buffer.from(publicKey));

/** The 32 bytes an address-credential authorisation must be signed over. */
export function authPayload(entry: xdr.SorobanAuthorizationEntry, expirationLedger: number, networkPassphrase: string): Buffer {
  const credentials = entry.credentials().address();
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(networkPassphrase)),
      nonce: credentials.nonce(),
      signatureExpirationLedger: expirationLedger,
      invocation: entry.rootInvocation(),
    }),
  );
  return hash(preimage.toXDR());
}

/** DER `SEQUENCE { INTEGER r, INTEGER s }` → 64 bytes r ‖ s, with s made low. */
export function compactSignature(der: Uint8Array): Uint8Array {
  if (der[0] !== 0x30) throw new Error("Signature is not DER.");
  let at = 2;
  const readInt = (): bigint => {
    if (der[at] !== 0x02) throw new Error("Malformed DER integer.");
    const len = der[at + 1]!;
    const bytes = der.slice(at + 2, at + 2 + len);
    at += 2 + len;
    return BigInt(`0x${Buffer.from(bytes).toString("hex") || "0"}`);
  };
  const r = readInt();
  let s = readInt();
  // ECDSA accepts (r, s) and (r, n − s); the network only accepts the low one.
  if (s > P256_N / 2n) s = P256_N - s;
  const out = new Uint8Array(64);
  out.set(to32(r), 0);
  out.set(to32(s), 32);
  return out;
}

function to32(n: bigint): Uint8Array {
  const hex = n.toString(16).padStart(64, "0");
  if (hex.length > 64) throw new Error("Signature component too large.");
  return Uint8Array.from(Buffer.from(hex, "hex"));
}

/** The contract's `WebAuthnSignature` struct. Map keys must be sorted. */
export function signatureScVal(assertion: Assertion): xdr.ScVal {
  const entry = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  return xdr.ScVal.scvMap([
    entry("authenticator_data", xdr.ScVal.scvBytes(Buffer.from(assertion.authenticatorData))),
    entry("client_data_json", xdr.ScVal.scvBytes(Buffer.from(assertion.clientDataJSON))),
    entry("signature", xdr.ScVal.scvBytes(Buffer.from(compactSignature(assertion.signature)))),
  ]);
}

/**
 * Signs every authorisation that belongs to `account` with the passkey and
 * returns the full list. Entries for other addresses are left as they are.
 */
export async function signAuthEntries(
  entries: xdr.SorobanAuthorizationEntry[],
  account: string,
  authenticator: Authenticator,
  expirationLedger: number,
  networkPassphrase: string,
): Promise<xdr.SorobanAuthorizationEntry[]> {
  const signed: xdr.SorobanAuthorizationEntry[] = [];
  for (const original of entries) {
    const credentials = original.credentials();
    const mine =
      credentials.switch() === xdr.SorobanCredentialsType.sorobanCredentialsAddress() &&
      Address.fromScAddress(credentials.address().address()).toString() === account;
    if (!mine) {
      signed.push(original);
      continue;
    }
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(original.toXDR());
    const assertion = await authenticator(authPayload(entry, expirationLedger, networkPassphrase));
    entry.credentials().address().signatureExpirationLedger(expirationLedger);
    entry.credentials().address().signature(signatureScVal(assertion));
    signed.push(entry);
  }
  return signed;
}

/**
 * The public keys that could have made this assertion. A passkey only hands
 * over its public key when it is created, so on a new device the account is
 * found from a sign-in signature instead: ECDSA leaves two candidates, and
 * only the real one has an account deployed at its address.
 */
export function recoverPublicKeys(assertion: Assertion): Uint8Array[] {
  const message = Buffer.concat([Buffer.from(assertion.authenticatorData), hash(Buffer.from(assertion.clientDataJSON))]);
  const digest = hash(message);
  const compact = compactSignature(assertion.signature);
  const keys: Uint8Array[] = [];
  for (const bit of [0, 1]) {
    try {
      const point = p256.Signature.fromCompact(compact).addRecoveryBit(bit).recoverPublicKey(digest);
      keys.push(point.toRawBytes(false));
    } catch {
      // No point for this recovery bit.
    }
  }
  return keys;
}

/** Unpadded base64url, as WebAuthn encodes challenges and credential ids. */
export const base64url = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const fromBase64url = (text: string): Uint8Array =>
  Uint8Array.from(Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
