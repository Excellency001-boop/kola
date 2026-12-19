/**
 * The relay pays fees for anyone who calls it, so what it refuses is its
 * security policy. These tests pin that policy down without a network.
 */
import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleRelay, vet } from "./relay";
import { HttpError, KOLA_ID } from "./shared";

const relayer = Keypair.random().publicKey();
const passkeyAccount = StrKey.encodeContract(Buffer.alloc(32, 1));
const otherContract = StrKey.encodeContract(Buffer.alloc(32, 2));

const call = (contract = KOLA_ID) =>
  new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName: "confirm",
    args: [nativeToScVal(1n, { type: "u64" })],
  });

const invoke = (contract = KOLA_ID) => xdr.HostFunction.hostFunctionTypeInvokeContract(call(contract));

const signedBy = (signer: string) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(signer).toScAddress(),
        nonce: new xdr.Int64(1),
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call()),
      subInvocations: [],
    }),
  });

const sourceAccountAuth = () =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: signedBy(passkeyAccount).rootInvocation(),
  });

/** The HTTP status vet() refuses with, or "ok". */
const verdict = (func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]) => {
  try {
    vet(func, auth, relayer);
    return "ok";
  } catch (err) {
    if (err instanceof HttpError) return err.status;
    throw err;
  }
};

describe("relay policy", () => {
  it("relays a Kola call signed by a passkey account", () => {
    expect(verdict(invoke(), [signedBy(passkeyAccount)])).toBe("ok");
  });

  it("refuses calls to any other contract", () => {
    expect(verdict(invoke(otherContract), [signedBy(passkeyAccount)])).toBe(403);
  });

  it("refuses anything that isn't a contract call, such as uploading code", () => {
    expect(verdict(xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from("0061736d", "hex")), [signedBy(passkeyAccount)])).toBe(400);
  });

  it("never lets an authorisation ride on the relay's own account", () => {
    expect(verdict(invoke(), [sourceAccountAuth()])).toBe(403);
    expect(verdict(invoke(), [signedBy(relayer)])).toBe(403);
  });

  it("only pays for passkey (contract) accounts, not ordinary G accounts", () => {
    expect(verdict(invoke(), [signedBy(Keypair.random().publicKey())])).toBe(403);
  });

  it("needs between one and four authorisations", () => {
    expect(verdict(invoke(), [])).toBe(400);
    expect(verdict(invoke(), Array.from({ length: 5 }, () => signedBy(passkeyAccount)))).toBe(400);
  });
});

describe("relay requests", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rejects unknown actions and malformed bodies", async () => {
    expect((await handleRelay(null)).status).toBe(400);
    expect((await handleRelay({ action: "drain" })).status).toBe(400);
    expect((await handleRelay({ action: "submit", func: "x", auth: [1] })).status).toBe(400);
  });

  it("rejects a public key that isn't an uncompressed P-256 point", async () => {
    expect((await handleRelay({ action: "create-account", publicKey: "02" + "ab".repeat(32) })).status).toBe(400);
  });

  it("rejects XDR it can't decode", async () => {
    expect((await handleRelay({ action: "submit", func: "not base64 xdr", auth: [] })).status).toBe(400);
  });

  it("applies the policy to submitted calls before touching the network", async () => {
    vi.stubEnv("KOLA_RELAYER_SECRET", Keypair.random().secret());
    const res = await handleRelay({
      action: "submit",
      func: invoke(otherContract).toXDR("base64"),
      auth: [signedBy(passkeyAccount).toXDR("base64")],
    });
    expect(res).toEqual({ status: 403, body: { ok: false, message: "Only calls to the Kola contract are relayed." } });
  });

  it("says so when the deployment has no relay key", async () => {
    vi.stubEnv("KOLA_RELAYER_SECRET", "");
    const res = await handleRelay({ action: "submit", func: invoke().toXDR("base64"), auth: [signedBy(passkeyAccount).toXDR("base64")] });
    expect(res.status).toBe(503);
  });
});
