/**
 * A full Kola lifecycle on testnet in which every party is a passkey account:
 * no party holds XLM, a seed phrase or a wallet. Each one signs with a P-256
 * passkey and the relay submits and pays the fees.
 *
 * The passkeys here are software ones that produce exactly what a browser's
 * `navigator.credentials.get` returns: authenticatorData, a clientDataJSON
 * carrying the challenge, and a DER signature. The signing, the relay and
 * the on-chain verification are the production code paths.
 *
 *   node scripts/passkey-e2e.ts [--base http://localhost:5173] [--out ../deployments/passkey-run.md]
 *
 * Needs the relay and sandbox desk at --base: `npm run dev` (forwards to the
 * public deployment when it has no keys), or the live site.
 */
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Address, BASE_FEE, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { accountAddress, base64url, publicKeyFromSpki, signAuthEntries, type Authenticator } from "../src/passkey/webauthn.ts";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : fallback;
};
const BASE = arg("base", "http://localhost:5173");
const OUT = arg("out", "");
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const KOLA = "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";
const KUSD_TOKEN = "CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM";
const RELAYER = "GDIUTGECIL7DZJW6VUBNYEJTTIHTKWMBR7FPBJG2ZWQSVAKZFUVIPQJT";
const KUSD = 10_000_000n;

const server = new rpc.Server(RPC_URL);
const log: { step: string; who: string; hash: string }[] = [];
const refused: { attempt: string; answer: string }[] = [];

interface Party {
  name: string;
  address: string;
  authenticator: Authenticator;
}

/** A software passkey: a P-256 key that answers like a platform authenticator. */
function softPasskey(origin: string): { publicKey: Uint8Array; authenticator: Authenticator } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const spki = publicKey.export({ format: "der", type: "spki" });
  const rpIdHash = createHash("sha256").update(new URL(origin).hostname).digest();
  let counter = 0;
  const authenticator: Authenticator = async (challenge) => {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge: base64url(challenge), origin, crossOrigin: false }),
    );
    counter += 1;
    const flags = 0x05; // user present + user verified
    const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([flags]), Buffer.from(new Uint32Array([counter]).buffer).reverse()]);
    const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
    const signature = sign("sha256", signed, privateKey as KeyObject); // DER, like a browser
    return { authenticatorData, clientDataJSON, signature };
  };
  return { publicKey: publicKeyFromSpki(new Uint8Array(spki)), authenticator };
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json()) as T & { ok: boolean; message: string };
  if (!res.ok || !json.ok) throw new Error(`${path}: ${json.message}`);
  return json;
}

async function newParty(name: string): Promise<Party> {
  const passkey = softPasskey(BASE);
  const expected = accountAddress(RELAYER, passkey.publicKey, PASSPHRASE);
  const created = await post<{ address: string; hash?: string }>("/api/relay", {
    action: "create-account",
    publicKey: Buffer.from(passkey.publicKey).toString("hex"),
  });
  if (created.address !== expected) throw new Error(`relay put ${name} at ${created.address}, expected ${expected}`);
  if (created.hash) log.push({ step: "Create passkey account", who: name, hash: created.hash });
  console.log(`${name.padEnd(9)} ${created.address}`);
  return { name, address: created.address, authenticator: passkey.authenticator };
}

/** Simulates a Kola call, has the party's passkey sign it, and relays it. */
async function call(party: Party, step: string, fn: string, args: xdr.ScVal[], contract = KOLA): Promise<xdr.ScVal | undefined> {
  const op = Operation.invokeContractFunction({ contract, function: fn, args });
  const source = await server.getAccount(RELAYER);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${step}: ${sim.error}`);
  const { sequence } = await server.getLatestLedger();
  const auth = await signAuthEntries(sim.result?.auth ?? [], party.address, party.authenticator, sequence + 60, PASSPHRASE);

  const func = (tx.operations[0] as Operation.InvokeHostFunction).func;
  const { hash } = await post<{ hash: string }>("/api/relay", {
    action: "submit",
    func: func.toXDR("base64"),
    auth: auth.map((a) => a.toXDR("base64")),
  });
  log.push({ step, who: party.name, hash });
  console.log(`  ✓ ${step.padEnd(34)} ${hash}`);
  const result = await server.getTransaction(hash);
  return result.status === rpc.Api.GetTransactionStatus.SUCCESS ? result.returnValue : undefined;
}

async function expectRefused(attempt: string, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (err) {
    const answer = (err instanceof Error ? err.message : String(err)).split("\n")[0]!.slice(0, 140);
    refused.push({ attempt, answer });
    console.log(`  ✗ refused: ${attempt}\n      ${answer}`);
    return;
  }
  throw new Error(`NOT refused: ${attempt}`);
}

async function readInvoice(id: bigint) {
  const op = Operation.invokeContractFunction({ contract: KOLA, function: "invoice", args: [nativeToScVal(id, { type: "u64" })] });
  const tx = new TransactionBuilder(await server.getAccount(RELAYER), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error("couldn't read the invoice");
  return scValToNative(sim.result.retval) as { status: [string]; funder?: string; supplier: string; buyer: string };
}

async function main() {
  console.log(`Relay and desk: ${BASE}\n`);
  const supplier = await newParty("Supplier");
  const buyer = await newParty("Buyer");
  const funder = await newParty("Funder");
  const addr = (p: Party) => new Address(p.address).toScVal();
  const stamp = new Date().toISOString();

  const onboard = await post<{ hash?: string }>("/api/sandbox", { action: "onboard-buyer", address: buyer.address, name: "Passkey Foods Ltd" });
  if (onboard.hash) log.push({ step: "Register buyer (admin, sandbox desk)", who: "Kola admin", hash: onboard.hash });
  console.log(`  ✓ ${"Register buyer (admin)".padEnd(34)} ${onboard.hash ?? "already registered"}`);
  await call(buyer, "Accept registration", "accept_registration", [addr(buyer)]);

  const doc = createHash("sha256").update(`Passkey e2e invoice ${stamp} ${supplier.address}`).digest();
  const due = BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400);
  const created = await call(supplier, "Issue invoice (1,200 KUSD, 97.5%)", "create_invoice", [
    addr(supplier),
    addr(buyer),
    nativeToScVal(1_200n * KUSD, { type: "i128" }),
    nativeToScVal(9_750, { type: "u32" }),
    nativeToScVal(due, { type: "u64" }),
    xdr.ScVal.scvBytes(doc),
  ]);
  const id = BigInt(scValToNative(created!) as bigint);
  console.log(`    invoice #${id}`);
  const idVal = nativeToScVal(id, { type: "u64" });

  await call(buyer, "Confirm invoice", "confirm", [idVal]);

  for (const p of [funder, buyer]) {
    const sent = await post<{ hash?: string }>("/api/sandbox", { action: "send-kusd", address: p.address });
    if (sent.hash) log.push({ step: "Send test KUSD (issuer)", who: p.name, hash: sent.hash });
  }
  await call(funder, "Fund invoice", "fund", [addr(funder), idVal]);
  await call(buyer, "Repay invoice", "repay", [addr(buyer), idVal]);

  // The guards: each attempt below must be refused.
  const doc2 = createHash("sha256").update(`Passkey e2e second invoice ${stamp}`).digest();
  const second = await call(supplier, "Issue a second invoice", "create_invoice", [
    addr(supplier),
    addr(buyer),
    nativeToScVal(500n * KUSD, { type: "i128" }),
    nativeToScVal(9_700, { type: "u32" }),
    nativeToScVal(due, { type: "u64" }),
    xdr.ScVal.scvBytes(doc2),
  ]);
  const id2 = nativeToScVal(BigInt(scValToNative(second!) as bigint), { type: "u64" });
  const impostor: Party = { name: "Impostor", address: buyer.address, authenticator: softPasskey(BASE).authenticator };
  await expectRefused("Another passkey signs as the buyer to confirm", () => call(impostor, "", "confirm", [id2]));
  await expectRefused("Relay asked to move the funder's KUSD directly", () =>
    call(funder, "", "transfer", [addr(funder), addr(supplier), nativeToScVal(KUSD, { type: "i128" })], KUSD_TOKEN),
  );
  await call(buyer, "Reject the second invoice", "reject", [id2]);

  const final = await readInvoice(id);
  if (final.status[0] !== "Repaid" || final.funder !== funder.address) throw new Error(`unexpected final state: ${JSON.stringify(final.status)}`);
  console.log(`\nInvoice #${id} is Repaid. Every party was a passkey account.`);

  if (OUT) {
    const rows = log.map((l) => `| ${l.step} | ${l.who} | [\`${l.hash.slice(0, 16)}…\`](https://stellar.expert/explorer/testnet/tx/${l.hash}) |`);
    writeFileSync(
      OUT,
      [
        "# Passkey run on testnet",
        "",
        `Produced by \`web/scripts/passkey-e2e.ts\` on ${stamp.slice(0, 10)}. Every party is a passkey account (contracts/passkey-account): no XLM, no seed phrase, no wallet. The relay submitted each call and paid its fee; each call was authorised by that party's passkey signature, checked on-chain.`,
        "",
        "| Party | Passkey account |",
        "|---|---|",
        ...[supplier, buyer, funder].map((p) => `| ${p.name} | [\`${p.address}\`](https://stellar.expert/explorer/testnet/contract/${p.address}) |`),
        "",
        `Invoice: #${id} on Kola \`${KOLA}\`, final status **Repaid**.`,
        "",
        "| Step | Signed by | Transaction |",
        "|---|---|---|",
        ...rows,
        "",
        "Refused, as they should be:",
        "",
        "| Attempt | Answer |",
        "|---|---|",
        ...refused.map((r) => `| ${r.attempt} | ${r.answer.replace(/\|/g, "/")} |`),
        "",
        "Run it again with `cd web && node scripts/passkey-e2e.ts` (against `npm run dev`) to get your own hashes.",
        "",
      ].join("\n"),
    );
    console.log(`Wrote ${OUT}`);
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
