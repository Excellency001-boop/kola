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
 * and never reach the browser. Both G… accounts and C… passkey accounts work.
 */
import { Address, BASE_FEE, Horizon, Operation, StrKey, TransactionBuilder, Asset, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Client } from "../src/contract/generated.js";
import { HttpError, KOLA_ID, PASSPHRASE, RPC_URL, failure, secret, serialized, withSeqRetry } from "./shared.js";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const KUSD = new Asset("KUSD", "GAHMOCWQZNZA2JRHDNVFWGM2GQRLHW747MZBMV6XQ4AF3BOJJ3FNQLTX");
const KUSD_DECIMALS = 7;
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
  if (StrKey.isValidContract(address)) return sendKusdToContract(address);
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

/**
 * Contract accounts (passkey accounts) hold KUSD inside the token contract,
 * with no trustline, so the issuer sends it with the token's `transfer`,
 * which for the issuer creates the KUSD.
 */
async function sendKusdToContract(address: string): Promise<SandboxResponse> {
  const issuer = secret("KOLA_ISSUER_SECRET");
  const server = new rpc.Server(RPC_URL);
  const sac = KUSD.contractId(PASSPHRASE);
  const call = (fn: string, args: ReturnType<typeof nativeToScVal>[]) =>
    Operation.invokeContractFunction({ contract: sac, function: fn, args });

  const probe = new TransactionBuilder(await server.getAccount(issuer.publicKey()), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(call("balance", [new Address(address).toScVal()]))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(probe);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new HttpError(502, "Couldn't read the account's KUSD balance.");
  const balance = BigInt(scValToNative(sim.result.retval) as bigint);
  if (balance >= BigInt(TOP_UP_BELOW) * 10n ** BigInt(KUSD_DECIMALS)) return { ok: true, message: "Balance is already above 10,000 KUSD." };

  const amount = BigInt(GRANT) * 10n ** BigInt(KUSD_DECIMALS);
  const hash = await serialized(issuer.publicKey(), () =>
    withSeqRetry(async () => {
      const source = await server.getAccount(issuer.publicKey());
      const raw = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(call("transfer", [new Address(issuer.publicKey()).toScVal(), new Address(address).toScVal(), nativeToScVal(amount, { type: "i128" })]))
        .setTimeout(60)
        .build();
      const tx = await server.prepareTransaction(raw);
      tx.sign(issuer);
      const sent = await server.sendTransaction(tx);
      if (sent.status === "ERROR") throw new Error(`send failed: ${sent.errorResult?.result().switch().name ?? "unknown"}`);
      const final = await server.pollTransaction(sent.hash, { attempts: 30 });
      if (final.status !== "SUCCESS") throw new HttpError(502, "The transfer did not confirm. Try again.");
      return sent.hash;
    }),
  );
  return { ok: true, message: `Sent ${GRANT} KUSD.`, hash };
}

/** Validates the request and runs it. Returns an HTTP status and JSON body. */
export async function handleSandbox(body: unknown): Promise<{ status: number; body: SandboxResponse }> {
  try {
    const req = body as Partial<SandboxRequest> | null;
    const address = typeof req?.address === "string" ? req.address : "";
    if (!req || typeof req !== "object" || !(StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address)))
      throw new HttpError(400, "A valid G… or C… account address is required.");
    if (req.action === "onboard-buyer")
      return { status: 200, body: await onboardBuyer(address, String(req.name ?? ""), req.country) };
    if (req.action === "send-kusd") return { status: 200, body: await sendKusd(address) };
    throw new HttpError(400, "Unknown action.");
  } catch (err) {
    return failure(err);
  }
}
