/**
 * Account plumbing for testnet: friendbot funding, the KUSD trustline and
 * balances. Kola itself never touches any of this.
 *
 * Two kinds of account: classic G… accounts (wallets, test keys) hold KUSD
 * on a trustline, read from Horizon; passkey accounts are contracts (C…) and
 * hold KUSD in the token contract's own storage, read straight from the ledger.
 */
import { Address, Asset, BASE_FEE, Horizon, Operation, StrKey, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";
import { config } from "../config";
import { toKolaError } from "./errors";
import { server, type KeySigner } from "./kola";
import { parseAmount } from "../lib/money";

const horizon = new Horizon.Server(config.horizonUrl);
export const kusd = new Asset(config.token.code, config.token.issuer);

export interface AccountState {
  exists: boolean;
  /** A contract account (passkey): no XLM needed, fees are paid by the relay. */
  contract: boolean;
  xlm: bigint;
  /** null when the account has no KUSD trustline. */
  kusd: bigint | null;
}

const instanceKey = (address: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(address).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );

/** Where the KUSD token contract keeps a contract's balance. */
const balanceKey = (address: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(config.token.contractId).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Balance"), new Address(address).toScVal()]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );

async function getContractAccountState(address: string): Promise<AccountState> {
  const instance = instanceKey(address).toXDR("base64");
  const { entries } = await server.getLedgerEntries(instanceKey(address), balanceKey(address));
  const exists = entries.some((e) => e.key.toXDR("base64") === instance);
  const balance = entries.find((e) => e.key.toXDR("base64") !== instance);
  const amount = balance ? BigInt((scValToNative(balance.val.contractData().val()) as { amount: bigint }).amount) : 0n;
  return { exists, contract: true, xlm: 0n, kusd: amount };
}

export async function contractAccountExists(address: string): Promise<boolean> {
  const { entries } = await server.getLedgerEntries(instanceKey(address));
  return entries.length > 0;
}

export async function getAccountState(address: string): Promise<AccountState> {
  if (StrKey.isValidContract(address)) {
    try {
      return await getContractAccountState(address);
    } catch (err) {
      throw toKolaError(err);
    }
  }
  try {
    const account = await horizon.loadAccount(address);
    let xlm = 0n;
    let token: bigint | null = null;
    for (const b of account.balances) {
      if (b.asset_type === "native") xlm = parseAmount(b.balance) ?? 0n;
      else if ("asset_code" in b && b.asset_code === config.token.code && b.asset_issuer === config.token.issuer)
        token = parseAmount(b.balance) ?? 0n;
    }
    return { exists: true, contract: false, xlm, kusd: token };
  } catch (err) {
    if ((err as { response?: { status?: number } }).response?.status === 404) return { exists: false, contract: false, xlm: 0n, kusd: null };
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
export async function addTrustline(signer: KeySigner): Promise<string> {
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
