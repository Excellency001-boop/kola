/** Pieces shared by the server functions: settings, signing keys, queueing. */
import { Keypair } from "@stellar/stellar-sdk";

export const RPC_URL = process.env.KOLA_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const PASSPHRASE = "Test SDF Network ; September 2015";
export const KOLA_ID = process.env.VITE_KOLA_CONTRACT_ID ?? "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A signing key from the environment. These never reach the browser. */
export function secret(name: string): Keypair {
  const value = process.env[name];
  if (!value) throw new HttpError(503, "This desk isn't configured on this deployment.");
  return Keypair.fromSecret(value);
}

/**
 * One signing account can only have one transaction in flight (sequence
 * numbers), so requests for the same signer are queued, and a stale
 * sequence is retried once.
 */
const queues = new Map<string, Promise<unknown>>();
export function serialized<T>(signer: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(signer) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(job);
  queues.set(signer, run.catch(() => undefined));
  return run;
}

export async function withSeqRetry<T>(job: () => Promise<T>): Promise<T> {
  try {
    return await job();
  } catch (err) {
    if (!/bad_seq|txBadSeq/i.test(String(err))) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    return job();
  }
}

/** Turns any thrown error into an HTTP status and a JSON body. */
export function failure(err: unknown): { status: number; body: { ok: false; message: string } } {
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : "Unexpected error.";
  return { status, body: { ok: false, message } };
}
