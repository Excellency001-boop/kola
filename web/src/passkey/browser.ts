/**
 * The browser's half of passkey accounts: creating a passkey, asking it to
 * sign, and talking to the relay. The passkey never leaves the device; the
 * app only ever sees its public key and its signatures.
 */
import { Buffer } from "buffer";
import { config } from "../config";
import { KolaError } from "../contract/errors";
import { accountAddress, base64url, fromBase64url, publicKeyFromSpki, recoverPublicKeys, type Assertion, type Authenticator } from "./webauthn";

/** ES256: ECDSA on P-256 with SHA-256, the curve Stellar verifies natively. */
const ES256 = -7;
const TIMEOUT = 120_000;

export const passkeysSupported = () =>
  typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** Turns the browser's terse WebAuthn errors into something a person can act on. */
function explain(err: unknown): never {
  const name = (err as { name?: string }).name;
  if (name === "NotAllowedError") throw new KolaError("The passkey prompt was closed or timed out. Nothing was signed.");
  if (name === "InvalidStateError") throw new KolaError("This device already has a passkey for this account.");
  if (name === "SecurityError") throw new KolaError("Passkeys need a secure page (https or localhost).");
  throw err instanceof Error ? err : new KolaError(String(err));
}

export interface NewPasskey {
  credentialId: string;
  /** Uncompressed P-256 point, 65 bytes. */
  publicKey: Uint8Array;
}

/** Creates a discoverable passkey bound to this site, with user verification. */
export async function createPasskey(label: string): Promise<NewPasskey> {
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { id: location.hostname, name: "Kola" },
        user: { id: random(16), name: label, displayName: label },
        pubKeyCredParams: [{ type: "public-key", alg: ES256 }],
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
        timeout: TIMEOUT,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    explain(err);
  }
  if (!credential) throw new KolaError("No passkey was created.");
  const response = credential.response as AuthenticatorAttestationResponse;
  if (response.getPublicKeyAlgorithm() !== ES256) throw new KolaError("This passkey doesn't use P-256, which Stellar needs.");
  const spki = response.getPublicKey();
  if (!spki) throw new KolaError("This browser didn't hand over the passkey's public key.");
  return { credentialId: base64url(new Uint8Array(credential.rawId)), publicKey: publicKeyFromSpki(new Uint8Array(spki)) };
}

async function assert(challenge: Uint8Array, credentialId?: string): Promise<Assertion & { credentialId: string }> {
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.get({
      publicKey: {
        challenge: Uint8Array.from(challenge),
        rpId: location.hostname,
        userVerification: "required",
        allowCredentials: credentialId ? [{ type: "public-key", id: Uint8Array.from(fromBase64url(credentialId)) }] : [],
        timeout: TIMEOUT,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    explain(err);
  }
  if (!credential) throw new KolaError("The passkey didn't sign.");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    credentialId: base64url(new Uint8Array(credential.rawId)),
    authenticatorData: new Uint8Array(response.authenticatorData),
    clientDataJSON: new Uint8Array(response.clientDataJSON),
    signature: new Uint8Array(response.signature),
  };
}

/** Signs Soroban authorisations with one specific passkey. */
export const passkeyAuthenticator =
  (credentialId: string): Authenticator =>
  (challenge) =>
    assert(challenge, credentialId);

/**
 * Sign-in with any passkey this site has on the device (or synced to it).
 * Returns the credential and the addresses its key could control.
 */
export async function discoverPasskey(): Promise<{ credentialId: string; candidates: { publicKey: Uint8Array; address: string }[] }> {
  const assertion = await assert(random(32));
  return {
    credentialId: assertion.credentialId,
    candidates: recoverPublicKeys(assertion).map((publicKey) => ({
      publicKey,
      address: accountAddress(config.relayer, publicKey, config.networkPassphrase),
    })),
  };
}

export interface RelayResult {
  ok: boolean;
  message: string;
  address?: string;
  hash?: string;
}

export async function callRelay(body: Record<string, unknown>): Promise<RelayResult> {
  let res: Response;
  try {
    res = await fetch(config.relayUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new KolaError("Can't reach the Kola relay. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as RelayResult | null;
  if (!res.ok || !json?.ok) throw new KolaError(json?.message ?? `The relay is unavailable (${res.status}).`);
  return json;
}

/**
 * Has the relay deploy the account for this key. The address is computed
 * here too, so a relay that put the account anywhere else would be caught.
 */
export async function deployAccount(publicKey: Uint8Array): Promise<{ address: string; hash?: string }> {
  const expected = accountAddress(config.relayer, publicKey, config.networkPassphrase);
  const result = await callRelay({ action: "create-account", publicKey: Buffer.from(publicKey).toString("hex") });
  if (result.address !== expected) throw new KolaError("The relay returned an account that doesn't belong to this passkey.");
  return { address: expected, hash: result.hash };
}
