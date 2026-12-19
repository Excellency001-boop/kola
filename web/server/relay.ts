/**
 * Relay: submits transactions for passkey accounts and pays their fees.
 *
 * A passkey account (contracts/passkey-account) is a contract, so it can't be
 * the source of a transaction or pay a fee. The relay's own account does
 * both. The relay never authorises anything itself:
 *
 * - `create-account` deploys a passkey account for a public key, at the
 *   address that key determines (salt = SHA-256 of the key).
 * - `submit` takes a call to the Kola contract plus its authorisations,
 *   already signed by passkeys in the browser, and submits it. It refuses
 *   any call to another contract, and any authorisation that would ride on
 *   the relay's own account (source-account credentials), so the relay key
 *   can't be made to sign for anything.
 *
 * The relay key (KOLA_RELAYER_SECRET) has no role in Kola; it only holds XLM.
 */
import { Address, BASE_FEE, Operation, StrKey, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { accountAddress, accountSalt } from "../src/passkey/webauthn.js";
import { HttpError, KOLA_ID, PASSPHRASE, RPC_URL, checkFinal, failure, secret, serialized, withSeqRetry } from "./shared.js";

/** SHA-256 of contracts/passkey-account's WASM, uploaded to testnet. */
export const PASSKEY_ACCOUNT_WASM = process.env.KOLA_PASSKEY_WASM ?? "84db29f9d6d66f4e06dc382c724fbc5d1b8f9bbb84106ef23f16554f70ed95c9";
/** Refuse anything that would cost the relay more than 1 XLM. */
const MAX_FEE_STROOPS = 10_000_000n;
const MAX_AUTH_ENTRIES = 4;

export type RelayRequest =
  | { action: "create-account"; publicKey: string }
  | { action: "submit"; func: string; auth: string[] };

export interface RelayResponse {
  ok: boolean;
  message: string;
  address?: string;
  hash?: string;
}

const server = () => new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith("http://") });

async function createAccount(publicKeyHex: string): Promise<RelayResponse> {
  if (!/^04[0-9a-f]{128}$/i.test(publicKeyHex)) throw new HttpError(400, "publicKey must be a 65-byte uncompressed P-256 key, in hex.");
  const publicKey = Uint8Array.from(Buffer.from(publicKeyHex, "hex"));
  const relayer = secret("KOLA_RELAYER_SECRET");
  const address = accountAddress(relayer.publicKey(), publicKey, PASSPHRASE);
  const rpcServer = server();

  const sent = await serialized(relayer.publicKey(), () =>
    withSeqRetry(async () => {
      // Checked on every attempt, so a retry never deploys twice.
      if (await accountExists(rpcServer, address)) return null;
      const source = await rpcServer.getAccount(relayer.publicKey());
      const raw = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(
          Operation.createCustomContract({
            address: new Address(relayer.publicKey()),
            wasmHash: Buffer.from(PASSKEY_ACCOUNT_WASM, "hex"),
            salt: accountSalt(publicKey),
            constructorArgs: [xdr.ScVal.scvBytes(Buffer.from(publicKey))],
          }),
        )
        .setTimeout(60)
        .build();
      return sendAndWait(rpcServer, await rpcServer.prepareTransaction(raw), relayer);
    }),
  );
  if (!sent) return { ok: true, message: "Account already exists.", address };
  return { ok: true, message: "Account created.", address, hash: sent };
}

async function accountExists(rpcServer: rpc.Server, address: string): Promise<boolean> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(address).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const { entries } = await rpcServer.getLedgerEntries(key);
  return entries.length > 0;
}

/** Checks a submitted call is one the relay will pay for. Throws an HttpError if not. */
export function vet(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], relayer: string) {
  if (func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract())
    throw new HttpError(400, "Only contract calls are relayed.");
  const target = Address.fromScAddress(func.invokeContract().contractAddress()).toString();
  if (target !== KOLA_ID) throw new HttpError(403, "Only calls to the Kola contract are relayed.");
  if (auth.length === 0 || auth.length > MAX_AUTH_ENTRIES) throw new HttpError(400, "Expected 1 to 4 signed authorisations.");
  for (const entry of auth) {
    const credentials = entry.credentials();
    if (credentials.switch() !== xdr.SorobanCredentialsType.sorobanCredentialsAddress())
      throw new HttpError(403, "Authorisations must be signed by their own account, not the relay's.");
    const signer = Address.fromScAddress(credentials.address().address()).toString();
    if (signer === relayer || !StrKey.isValidContract(signer)) throw new HttpError(403, "Only passkey accounts are relayed.");
  }
}

async function submit(funcXdr: string, authXdr: string[]): Promise<RelayResponse> {
  let func: xdr.HostFunction;
  let auth: xdr.SorobanAuthorizationEntry[];
  try {
    func = xdr.HostFunction.fromXDR(funcXdr, "base64");
    auth = authXdr.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"));
  } catch {
    throw new HttpError(400, "func and auth must be base64 XDR.");
  }
  const relayer = secret("KOLA_RELAYER_SECRET");
  vet(func, auth, relayer.publicKey());

  const rpcServer = server();
  const sent = await serialized(relayer.publicKey(), () =>
    withSeqRetry(async () => {
      const source = await rpcServer.getAccount(relayer.publicKey());
      const raw = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(Operation.invokeHostFunction({ func, auth }))
        .setTimeout(60)
        .build();
      // Simulation runs each account's __check_auth against the signatures,
      // so a bad passkey signature fails here and costs nothing.
      const sim = await rpcServer.simulateTransaction(raw);
      if (rpc.Api.isSimulationError(sim)) throw new HttpError(422, sim.error);
      const tx = rpc.assembleTransaction(raw, sim).build();
      if (BigInt(tx.fee) > MAX_FEE_STROOPS) throw new HttpError(422, "That call would cost more than the relay pays for.");
      return sendAndWait(rpcServer, tx, relayer);
    }),
  );
  return { ok: true, message: "Submitted.", hash: sent };
}

async function sendAndWait(rpcServer: rpc.Server, tx: ReturnType<TransactionBuilder["build"]>, relayer: ReturnType<typeof secret>): Promise<string> {
  tx.sign(relayer);
  const sent = await rpcServer.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send failed: ${sent.errorResult?.result().switch().name ?? "unknown"}`);
  const final = await rpcServer.pollTransaction(sent.hash, { attempts: 30 });
  checkFinal(final.status, `Transaction ${sent.hash} failed on-chain.`);
  return sent.hash;
}

/** Validates the request and runs it. Returns an HTTP status and JSON body. */
export async function handleRelay(body: unknown): Promise<{ status: number; body: RelayResponse }> {
  try {
    const req = body as Partial<RelayRequest> | null;
    if (!req || typeof req !== "object") throw new HttpError(400, "Expected a JSON body.");
    if (req.action === "create-account" && typeof req.publicKey === "string")
      return { status: 200, body: await createAccount(req.publicKey) };
    if (req.action === "submit" && typeof req.func === "string" && Array.isArray(req.auth) && req.auth.every((a) => typeof a === "string"))
      return { status: 200, body: await submit(req.func, req.auth) };
    throw new HttpError(400, "Unknown action.");
  } catch (err) {
    return failure(err);
  }
}
