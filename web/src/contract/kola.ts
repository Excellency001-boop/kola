/**
 * The one place the app talks to the Kola contract.
 *
 * Reads go straight to Soroban RPC (ledger entries in one batch where
 * possible). Writes go through the generated client and are signed by
 * whoever the user is acting as: a wallet or test key signs the whole
 * transaction; a passkey account signs only its authorisation, and the
 * relay submits it and pays the fee.
 */
import { Buffer } from "buffer";
import { Address, Operation, rpc, xdr } from "@stellar/stellar-sdk";
import { Client, type Invoice as RawInvoice, type BuyerProfile as RawProfile, type BuyerRecord as RawRecord } from "./generated";
import { config } from "../config";
import { KolaError, contractErrors, toKolaError } from "./errors";
import { signAuthEntries, type Authenticator } from "../passkey/webauthn";
import { callRelay } from "../passkey/browser";

/** Plain http is only for a local node (e.g. stellar/quickstart); public RPCs are https. */
const allowHttp = config.rpcUrl.startsWith("http://");

export const server = new rpc.Server(config.rpcUrl, { allowHttp });

export type Status = "Issued" | "Confirmed" | "Funded" | "Repaid" | "Rejected" | "Cancelled" | "Defaulted";

export interface Invoice {
  id: number;
  supplier: string;
  buyer: string;
  faceValue: bigint;
  askBps: number;
  dueDate: number;
  docHash: string;
  status: Status;
  funder: string | null;
  createdAt: number;
  confirmedAt: number | null;
  fundedAt: number | null;
  closedAt: number | null;
}

export interface BuyerProfile {
  name: string;
  registrationId: string;
  country: string;
  status: "Pending" | "Verified" | "Suspended";
  registeredAt: number;
  verifiedAt: number | null;
}

export interface BuyerRecord {
  confirmed: number;
  rejected: number;
  repaidOnTime: number;
  repaidLate: number;
  defaulted: number;
  volumeRepaid: bigint;
}

export interface KolaConfig {
  admin: string;
  token: string;
  treasury: string;
  feeBps: number;
  gracePeriod: number;
}

/** Signs a transaction envelope (base64 XDR) as `address`. */
export type SignFn = (txXdr: string, address: string) => Promise<string>;

/** A Stellar account that signs whole transactions (wallet or test key). */
export interface KeySigner {
  address: string;
  sign: SignFn;
}

/** A passkey account: a contract that signs authorisations, never transactions. */
export interface PasskeySigner {
  address: string;
  passkey: Authenticator;
}

export type Signer = KeySigner | PasskeySigner;

export const isPasskey = (s: Signer): s is PasskeySigner => "passkey" in s;

const opt = <T,>(v: T | undefined | null) => (v === undefined ? null : v);
const num = (v: bigint | number) => Number(v);

function toInvoice(raw: RawInvoice): Invoice {
  return {
    id: num(raw.id),
    supplier: raw.supplier,
    buyer: raw.buyer,
    faceValue: BigInt(raw.face_value),
    askBps: raw.ask_bps,
    dueDate: num(raw.due_date),
    docHash: Buffer.from(raw.doc_hash).toString("hex"),
    status: raw.status.tag,
    funder: opt(raw.funder),
    createdAt: num(raw.created_at),
    confirmedAt: raw.confirmed_at == null ? null : num(raw.confirmed_at),
    fundedAt: raw.funded_at == null ? null : num(raw.funded_at),
    closedAt: raw.closed_at == null ? null : num(raw.closed_at),
  };
}

function toProfile(raw: RawProfile): BuyerProfile {
  return {
    name: raw.name,
    registrationId: raw.registration_id,
    country: raw.country,
    status: raw.status.tag,
    registeredAt: num(raw.registered_at),
    verifiedAt: raw.verified_at == null ? null : num(raw.verified_at),
  };
}

function toRecord(raw: RawRecord): BuyerRecord {
  return {
    confirmed: raw.confirmed,
    rejected: raw.rejected,
    repaidOnTime: raw.repaid_on_time,
    repaidLate: raw.repaid_late,
    defaulted: raw.defaulted,
    volumeRepaid: BigInt(raw.volume_repaid),
  };
}

function client(signer?: Signer): Client {
  // A passkey account can't be a transaction source, so its calls are
  // simulated with the relay as the source, as the relay will submit them.
  const key = signer && !isPasskey(signer) ? signer : undefined;
  return new Client({
    contractId: config.kolaId,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
    allowHttp,
    publicKey: signer ? (key ? key.address : config.relayer) : undefined,
    signTransaction: key
      ? async (txXdr: string) => ({ signedTxXdr: await key.sign(txXdr, key.address), signerAddress: key.address })
      : undefined,
  });
}

const reader = client();

/** Unwraps a contract `Result`, turning an `Err` into a readable KolaError. */
function unwrap<T>(result: { isErr(): boolean; unwrap(): T; unwrapErr(): { message: string } }): T {
  if (result.isErr()) {
    const err = result.unwrapErr() as { message: string; code?: number };
    const code = typeof err.code === "number" ? err.code : undefined;
    throw new KolaError(code !== undefined ? (contractErrors[code] ?? err.message) : err.message, code);
  }
  return result.unwrap();
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function getConfig(): Promise<KolaConfig> {
  const { result } = await reader.config();
  return {
    admin: result.admin,
    token: result.token,
    treasury: result.treasury,
    feeBps: result.fee_bps,
    gracePeriod: num(result.grace_period),
  };
}

export async function getInvoiceCount(): Promise<number> {
  const { result } = await reader.invoice_count();
  return num(result);
}

const invoiceKey = (id: number) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(config.kolaId).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Invoice"), xdr.ScVal.scvU64(new xdr.Uint64(BigInt(id)))]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );

const invoiceType = xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "Invoice" }));

/**
 * Every invoice ever created, read straight from contract storage in batches
 * of 200 ledger keys: one RPC round trip for a typical book, no indexer.
 */
export async function getAllInvoices(): Promise<Invoice[]> {
  const count = await getInvoiceCount();
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  const batches: number[][] = [];
  for (let i = 0; i < ids.length; i += 200) batches.push(ids.slice(i, i + 200));
  const results = await Promise.all(batches.map((batch) => server.getLedgerEntries(...batch.map(invoiceKey))));
  return results
    .flatMap((r) => r.entries)
    .map((entry) => toInvoice(reader.spec.scValToNative<RawInvoice>(entry.val.contractData().val(), invoiceType)))
    .sort((a, b) => b.id - a.id);
}

export async function getInvoice(id: number): Promise<Invoice> {
  const { result } = await reader.invoice({ id: BigInt(id) });
  return toInvoice(unwrap(result));
}

export async function getBuyerProfile(buyer: string): Promise<BuyerProfile | null> {
  const { result } = await reader.buyer_profile({ buyer });
  return result.isErr() ? null : toProfile(result.unwrap());
}

export async function getBuyerRecord(buyer: string): Promise<BuyerRecord> {
  const { result } = await reader.buyer_record({ buyer });
  return toRecord(result);
}

export async function findInvoiceForDocument(docHash: Uint8Array): Promise<number | null> {
  const { result } = await reader.invoice_for_doc({ doc_hash: Buffer.from(docHash) });
  return result == null ? null : num(result);
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface Receipt<T> {
  value: T;
  hash: string;
}

interface Assembled {
  result: unknown;
  built?: { operations: unknown[] };
  simulation?: rpc.Api.SimulateTransactionResponse;
  options: { method: string };
  signAndSend(): Promise<{
    result: unknown;
    sendTransactionResponse?: { hash: string };
    getTransactionResponse?: { txHash?: string };
  }>;
}

const unwrapIfResult = (value: unknown) =>
  value && typeof (value as { isErr?: unknown }).isErr === "function" ? unwrap(value as never) : value;

/**
 * The passkey path: sign this account's authorisation with the passkey, then
 * hand the call and the signature to the relay. The relay can't change the
 * call without breaking the signature, which covers the exact invocation.
 */
async function relay(tx: Assembled, signer: PasskeySigner): Promise<{ value: unknown; hash: string }> {
  const simulation = tx.simulation;
  if (!simulation || !rpc.Api.isSimulationSuccess(simulation)) throw new KolaError("The call couldn't be simulated.");
  const op = tx.built?.operations[0] as Operation.InvokeHostFunction | undefined;
  if (!op) throw new KolaError("Nothing to submit.");
  const { sequence } = await server.getLatestLedger();
  // Valid for about five minutes: long enough to answer the prompt, too short to hoard.
  const auth = await signAuthEntries(simulation.result?.auth ?? [], signer.address, signer.passkey, sequence + 60, config.networkPassphrase);
  const { hash } = await callRelay({ action: "submit", func: op.func.toXDR("base64"), auth: auth.map((a) => a.toXDR("base64")) });
  if (!hash) throw new KolaError("The relay didn't return a transaction.");
  const landed = await server.getTransaction(hash);
  const value =
    landed.status === rpc.Api.GetTransactionStatus.SUCCESS && landed.returnValue
      ? reader.spec.funcResToNative(tx.options.method, landed.returnValue)
      : undefined;
  return { value, hash };
}

async function send<T>(signer: Signer, build: (c: Client) => Promise<unknown>): Promise<Receipt<T>> {
  try {
    const tx = (await build(client(signer))) as Assembled;
    // Simulation already ran: surface contract errors before asking for a signature.
    const simulated = tx.result as { isErr?: () => boolean } | undefined;
    if (simulated && typeof simulated.isErr === "function") unwrap(simulated as never);
    if (isPasskey(signer)) {
      const { value, hash } = await relay(tx, signer);
      return { value: unwrapIfResult(value) as T, hash };
    }
    const sent = await tx.signAndSend();
    const value = sent.result as { isErr?: () => boolean };
    const hash = sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash ?? "";
    return { value: unwrapIfResult(value) as T, hash };
  } catch (err) {
    throw toKolaError(err);
  }
}

export const kola = {
  createInvoice: (s: Signer, a: { buyer: string; faceValue: bigint; askBps: number; dueDate: number; docHash: Uint8Array }) =>
    send<bigint>(s, (c) =>
      c.create_invoice({
        supplier: s.address,
        buyer: a.buyer,
        face_value: a.faceValue,
        ask_bps: a.askBps,
        due_date: BigInt(a.dueDate),
        doc_hash: Buffer.from(a.docHash),
      }),
    ),
  confirm: (s: Signer, id: number) => send<void>(s, (c) => c.confirm({ id: BigInt(id) })),
  reject: (s: Signer, id: number) => send<void>(s, (c) => c.reject({ id: BigInt(id) })),
  cancel: (s: Signer, id: number) => send<void>(s, (c) => c.cancel({ id: BigInt(id) })),
  fund: (s: Signer, id: number) => send<unknown>(s, (c) => c.fund({ funder: s.address, id: BigInt(id) })),
  repay: (s: Signer, id: number) => send<void>(s, (c) => c.repay({ payer: s.address, id: BigInt(id) })),
  markDefaulted: (s: Signer, id: number) => send<void>(s, (c) => c.mark_defaulted({ id: BigInt(id) })),
  acceptRegistration: (s: Signer) => send<void>(s, (c) => c.accept_registration({ buyer: s.address })),
};
