import { describe, expect, it } from "vitest";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  accountAddress,
  authPayload,
  base64url,
  compactSignature,
  fromBase64url,
  publicKeyFromSpki,
  recoverPublicKeys,
  signAuthEntries,
} from "./webauthn";

const PASSPHRASE = "Test SDF Network ; September 2015";
const RELAYER = "GDIUTGECIL7DZJW6VUBNYEJTTIHTKWMBR7FPBJG2ZWQSVAKZFUVIPQJT";
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const subtle = globalThis.crypto.subtle;
const alg = { name: "ECDSA", namedCurve: "P-256" } as const;

const toBig = (b: Uint8Array) => BigInt(`0x${Buffer.from(b).toString("hex")}`);
const to32 = (n: bigint) => Uint8Array.from(Buffer.from(n.toString(16).padStart(64, "0"), "hex"));

/** Encodes r ‖ s as DER, the way authenticators return signatures. */
function der(r: bigint, s: bigint): Uint8Array {
  const int = (n: bigint) => {
    let bytes = [...to32(n)];
    while (bytes.length > 1 && bytes[0] === 0) bytes = bytes.slice(1);
    if (bytes[0]! & 0x80) bytes = [0, ...bytes];
    return [0x02, bytes.length, ...bytes];
  };
  const body = [...int(r), ...int(s)];
  return Uint8Array.from([0x30, body.length, ...body]);
}

async function keyPair() {
  return subtle.generateKey(alg, true, ["sign", "verify"]);
}

describe("compactSignature", () => {
  it("turns DER into r ‖ s that still verifies, always with low s", async () => {
    const { privateKey, publicKey } = await keyPair();
    for (let i = 0; i < 12; i++) {
      const message = globalThis.crypto.getRandomValues(new Uint8Array(64));
      const raw = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, message));
      const r = toBig(raw.slice(0, 32));
      const s = toBig(raw.slice(32));
      for (const variant of [s, N - s]) {
        const compact = compactSignature(der(r, variant));
        expect(toBig(compact.slice(32)) <= N / 2n).toBe(true);
        expect(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, Uint8Array.from(compact), message)).toBe(true);
      }
    }
  });

  it("rejects input that isn't DER", () => {
    expect(() => compactSignature(new Uint8Array(64))).toThrow();
  });
});

describe("publicKeyFromSpki", () => {
  it("extracts the same point the key exports raw", async () => {
    const { publicKey } = await keyPair();
    const spki = new Uint8Array(await subtle.exportKey("spki", publicKey));
    const raw = new Uint8Array(await subtle.exportKey("raw", publicKey));
    expect(publicKeyFromSpki(spki)).toEqual(raw);
  });
});

describe("accountAddress", () => {
  it("is a contract address fixed by the key", async () => {
    const a = new Uint8Array(await subtle.exportKey("raw", (await keyPair()).publicKey));
    const b = new Uint8Array(await subtle.exportKey("raw", (await keyPair()).publicKey));
    const address = accountAddress(RELAYER, a, PASSPHRASE);
    expect(StrKey.isValidContract(address)).toBe(true);
    expect(accountAddress(RELAYER, a, PASSPHRASE)).toBe(address);
    expect(accountAddress(RELAYER, b, PASSPHRASE)).not.toBe(address);
  });
});

describe("signAuthEntries", () => {
  const account = "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";
  const other = "CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM";
  const entryFor = (address: string) =>
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(address).toScAddress(),
          nonce: xdr.Int64.fromString("42"),
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: new Address(account).toScAddress(),
            functionName: "confirm",
            args: [xdr.ScVal.scvU64(xdr.Uint64.fromString("7"))],
          }),
        ),
        subInvocations: [],
      }),
    });

  it("signs the account's entries over their payload and leaves the rest", async () => {
    const challenges: Uint8Array[] = [];
    const { privateKey } = await keyPair();
    const authenticator = async (challenge: Uint8Array) => {
      challenges.push(challenge);
      const raw = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, Uint8Array.from(challenge)));
      return {
        authenticatorData: new Uint8Array(37),
        clientDataJSON: new TextEncoder().encode("{}"),
        signature: der(toBig(raw.slice(0, 32)), toBig(raw.slice(32))),
      };
    };
    const mine = entryFor(account);
    const theirs = entryFor(other);
    const [signed, untouched] = await signAuthEntries([mine, theirs], account, authenticator, 1000, PASSPHRASE);

    expect(challenges).toHaveLength(1);
    expect(Buffer.from(challenges[0]!)).toEqual(authPayload(signed!, 1000, PASSPHRASE));
    expect(signed!.credentials().address().signatureExpirationLedger()).toBe(1000);
    expect(signed!.credentials().address().signature().switch().name).toBe("scvMap");
    expect(untouched!.toXDR("base64")).toBe(theirs.toXDR("base64"));
    // The original is not mutated.
    expect(mine.credentials().address().signatureExpirationLedger()).toBe(0);
  });
});

describe("base64url", () => {
  it("matches RFC 4648 §5 without padding and round-trips", () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => i);
    expect(base64url(bytes)).toBe("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8");
    expect(fromBase64url(base64url(bytes))).toEqual(bytes);
    expect(base64url(new Uint8Array([0xfb, 0xff]))).toBe("-_8");
  });
});

describe("recoverPublicKeys", () => {
  it("finds the passkey's key among the candidates of one sign-in", async () => {
    for (let i = 0; i < 6; i++) {
      const { privateKey, publicKey } = await keyPair();
      const raw = new Uint8Array(await subtle.exportKey("raw", publicKey));
      const authenticatorData = Uint8Array.from([...globalThis.crypto.getRandomValues(new Uint8Array(32)), 0x05, 0, 0, 0, 1]);
      const clientDataJSON = Uint8Array.from(Buffer.from(`{"type":"webauthn.get","challenge":"${base64url(globalThis.crypto.getRandomValues(new Uint8Array(32)))}"}`));
      const signed = Uint8Array.from([...authenticatorData, ...new Uint8Array(await subtle.digest("SHA-256", clientDataJSON))]);
      const rs = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, signed));
      const candidates = recoverPublicKeys({ authenticatorData, clientDataJSON, signature: der(toBig(rs.slice(0, 32)), toBig(rs.slice(32))) });
      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates.length).toBeLessThanOrEqual(2);
      expect(candidates.some((c) => Buffer.from(c).equals(Buffer.from(raw)))).toBe(true);
    }
  });
});
