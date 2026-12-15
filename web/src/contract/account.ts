/**
 * Classic-account plumbing for testnet: friendbot funding, the KUSD
 * trustline and balances. Kola itself never touches any of this.
 */
import { Asset, BASE_FEE, Horizon, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "../config";
import { toKolaError } from "./errors";
import { server, type Signer } from "./kola";
import { parseAmount } from "../lib/money";

const horizon = new Horizon.Server(config.horizonUrl);
export const kusd = new Asset(config.token.code, config.token.issuer);

export interface AccountState {
  exists: boolean;
  xlm: bigint;
  /** null when the account has no KUSD trustline. */
  kusd: bigint | null;
}

export async function getAccountState(address: string): Promise<AccountState> {
  try {
    const account = await horizon.loadAccount(address);
    let xlm = 0n;
    let token: bigint | null = null;
    for (const b of account.balances) {
      if (b.asset_type === "native") xlm = parseAmount(b.balance) ?? 0n;
      else if ("asset_code" in b && b.asset_code === config.token.code && b.asset_issuer === config.token.issuer)
        token = parseAmount(b.balance) ?? 0n;
    }
    return { exists: true, xlm, kusd: token };
  } catch (err) {
    if ((err as { response?: { status?: number } }).response?.status === 404) return { exists: false, xlm: 0n, kusd: null };
    throw toKolaError(err);
  }
}

export async function fundWithFriendbot(address: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${config.friendbotUrl}?addr=${encodeURIComponent(address)}`);
    if (res.ok) return;
    const body = await res.text();
    if (/already funded|createAccountAlreadyExist/i.test(body)) return;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw toKolaError("Friendbot could not fund the account. Testnet may be busy; try again in a minute.");
}

/** Adds the KUSD trustline. Returns the transaction hash. */
export async function addTrustline(signer: Signer): Promise<string> {
  try {
    const account = await server.getAccount(signer.address);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
      .addOperation(Operation.changeTrust({ asset: kusd }))
      .setTimeout(120)
      .build();
    const signed = TransactionBuilder.fromXDR(await signer.sign(tx.toXDR(), signer.address), config.networkPassphrase);
    const sent = await server.sendTransaction(signed);
    if (sent.status === "ERROR") throw new Error(`Transaction failed: ${sent.errorResult?.result().switch().name ?? "unknown"}`);
    const final = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (final.status !== "SUCCESS") throw new Error(`Transaction ${final.status.toLowerCase()}`);
    return sent.hash;
  } catch (err) {
    throw toKolaError(err);
  }
}
