/**
 * Sandbox desk: the two things a self-serve tester can't do alone on testnet.
 *
 * 1. Register a test buyer. On Kola only the admin can register a buyer, after
 *    checking the company off-chain. Here that check is skipped and the
 *    registration is marked SANDBOX. The buyer must still accept it from its
 *    own wallet, so the two-signature model is unchanged.
 * 2. Send test KUSD, which only the issuer can create.
 *
 * Secrets come from the environment (KOLA_ADMIN_SECRET, KOLA_ISSUER_SECRET)
 * and never reach the browser.
 */
import { BASE_FEE, Horizon, Keypair, Operation, StrKey, TransactionBuilder, Asset, rpc } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Client } from "../src/contract/generated.js";

const RPC_URL = process.env.KOLA_RPC_URL ?? "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const KOLA_ID = process.env.VITE_KOLA_CONTRACT_ID ?? "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";
const KUSD = new Asset("KUSD", "GAHMOCWQZNZA2JRHDNVFWGM2GQRLHW747MZBMV6XQ4AF3BOJJ3FNQLTX");
const GRANT = "25000";
const TOP_UP_BELOW = 10_000;
const COUNTRIES = new Set(["NG", "GH", "KE", "ZA", "CI", "SN", "EG", "RW", "TZ", "UG"]);

export type SandboxRequest =
  | { action: "onboard-buyer"; address: string; name: string; country?: string }
  | { action: "send-kusd"; address: string };

export interface SandboxResponse {
  ok: boolean;
  message: string;
  hash?: string;
}

/**
 * One signing account can only have one transaction in flight (sequence
 * numbers), so requests for the same signer are queued, and a stale
 * sequence is retried once.
 */
const queues = new Map<string, Promise<unknown>>();
function serialized<T>(signer: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(signer) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(job);
  queues.set(signer, run.catch(() => undefined));
  return run;
}

async function withSeqRetry<T>(job: () => Promise<T>): Promise<T> {
  try {
    return await job();
  } catch (err) {
    if (!/bad_seq|txBadSeq/i.test(String(err))) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    return job();
  }
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function secret(name: string): Keypair {
  const value = process.env[name];
  if (!value) throw new HttpError(503, "The sandbox desk isn't configured on this deployment.");
  return Keypair.fromSecret(value);
}

async function onboardBuyer(address: string, rawName: string, rawCountry?: string): Promise<SandboxResponse> {
  const name = rawName.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60) throw new HttpError(400, "Company name must be 2 to 60 characters.");
  const country = (rawCountry ?? "NG").toUpperCase();
  if (!COUNTRIES.has(country)) throw new HttpError(400, "Unsupported country.");

  const admin = secret("KOLA_ADMIN_SECRET");
  const kola = new Client({
    contractId: KOLA_ID,
    networkPassphrase: PASSPHRASE,
    rpcUrl: RPC_URL,
    publicKey: admin.publicKey(),
    ...basicNodeSigner(admin, PASSPHRASE),
  });

  const existing = (await kola.buyer_profile({ buyer: address })).result;
  if (existing.isOk()) {
    const status = existing.unwrap().status.tag;
    if (status !== "Suspended") return { ok: true, message: `Already registered (${status.toLowerCase()}).` };
  }

  const sent = await serialized(admin.publicKey(), () =>
    withSeqRetry(async () => {
      const tx = await kola.register_buyer({
        buyer: address,
        name: `${name} (sandbox)`.slice(0, 80),
        registration_id: `SANDBOX-${address.slice(-6)}`,
        country,
      });
      return tx.signAndSend();
    }),
  );
  const hash = sent.sendTransactionResponse?.hash ?? "";
  return { ok: true, message: "Registered. Accept it from the buyer's wallet to finish.", hash };
}

async function sendKusd(address: string): Promise<SandboxResponse> {
  const issuer = secret("KOLA_ISSUER_SECRET");
  const horizon = new Horizon.Server(HORIZON_URL);
  const target = await horizon.loadAccount(address).catch(() => {
    throw new HttpError(400, "That account doesn't exist on testnet yet.");
  });
  const line = target.balances.find(
    (b) => "asset_code" in b && b.asset_code === KUSD.code && b.asset_issuer === KUSD.issuer,
  );
  if (!line) throw new HttpError(400, "Add the KUSD trustline first.");
  if (Number(line.balance) >= TOP_UP_BELOW) return { ok: true, message: "Balance is already above 10,000 KUSD." };

  const server = new rpc.Server(RPC_URL);
  const hash = await serialized(issuer.publicKey(), () =>
    withSeqRetry(async () => {
      const source = await server.getAccount(issuer.publicKey());
      const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(Operation.payment({ destination: address, asset: KUSD, amount: GRANT }))
        .setTimeout(60)
        .build();
      tx.sign(issuer);
      const sent = await server.sendTransaction(tx);
      if (sent.status === "ERROR") throw new Error(`send failed: ${sent.errorResult?.result().switch().name ?? "unknown"}`);
      const final = await server.pollTransaction(sent.hash, { attempts: 30 });
      if (final.status !== "SUCCESS") throw new HttpError(502, "The payment did not confirm. Try again.");
      return sent.hash;
    }),
  );
  return { ok: true, message: `Sent ${GRANT} KUSD.`, hash };
}

/** Validates the request and runs it. Returns an HTTP status and JSON body. */
export async function handleSandbox(body: unknown): Promise<{ status: number; body: SandboxResponse }> {
  try {
    const req = body as Partial<SandboxRequest> | null;
    if (!req || typeof req !== "object" || typeof req.address !== "string" || !StrKey.isValidEd25519PublicKey(req.address))
      throw new HttpError(400, "A valid G… account address is required.");
    if (req.action === "onboard-buyer")
      return { status: 200, body: await onboardBuyer(req.address, String(req.name ?? ""), req.country) };
    if (req.action === "send-kusd") return { status: 200, body: await sendKusd(req.address) };
    throw new HttpError(400, "Unknown action.");
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : "Unexpected error.";
    return { status, body: { ok: false, message } };
  }
}
