/**
 * Who the user is acting as.
 *
 * Three ways in:
 *  - a passkey: a contract account on Stellar that only the passkey on this
 *    device (or synced to it) can sign for. No wallet, no XLM;
 *  - a wallet extension (Varial, formerly Freighter; xBull; Lobstr… via Stellar Wallets Kit).
 *    Like a passkey, one address plays whichever role the user picks;
 *  - sandbox: three testnet accounts created and kept in this browser, one per
 *    role, so a single person can run the whole flow. Test keys only.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "../config";
import type { Signer } from "../contract/kola";
import { contractAccountExists } from "../contract/account";
import { KolaError } from "../contract/errors";
import { createPasskey, deployAccount, discoverPasskey, passkeyAuthenticator } from "../passkey/browser";
import { directory } from "./directory";

export type Role = "supplier" | "buyer" | "funder";
export const roles: Role[] = ["supplier", "buyer", "funder"];

export interface LocalAccount {
  address: string;
  secret: string;
}

export type Session =
  | { kind: "none" }
  | { kind: "wallet"; address: string }
  | { kind: "passkey"; address: string; credentialId: string; name: string }
  | { kind: "sandbox"; accounts: Record<Role, LocalAccount>; names: Record<Role, string> };

const STORAGE = "kola.session.v1";

function loadSession(): Session {
  try {
    const raw = localStorage.getItem(STORAGE);
    return raw ? (JSON.parse(raw) as Session) : { kind: "none" };
  } catch {
    return { kind: "none" };
  }
}

export function localSigner(account: LocalAccount): Signer {
  const keypair = Keypair.fromSecret(account.secret);
  return {
    address: account.address,
    sign: async (txXdr) => {
      const tx = TransactionBuilder.fromXDR(txXdr, config.networkPassphrase);
      tx.sign(keypair);
      return tx.toXDR();
    },
  };
}

async function walletKit() {
  const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit/sdk"),
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
    import("@creit.tech/stellar-wallets-kit/types"),
  ]);
  if (!walletKit.ready) {
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: Networks.TESTNET,
      theme: {
        background: "#FFFDF8",
        "background-secondary": "#F7F5F0",
        "foreground-strong": "#1B1A17",
        foreground: "#1B1A17",
        "foreground-secondary": "#7A766C",
        primary: "#1B1A17",
        "primary-foreground": "#F7F5F0",
        transparent: "rgba(0,0,0,0)",
        lighter: "#FFFDF8",
        light: "#F7F5F0",
        "light-gray": "#EFEBE2",
        gray: "#CFC8BA",
        danger: "#9C2B1C",
        border: "#E2DDD2",
        shadow: "0 12px 32px -12px rgba(40,30,10,.25)",
        "border-radius": "6px",
        "font-family": "'IBM Plex Sans', system-ui, sans-serif",
      },
    });
    walletKit.ready = true;
  }
  return StellarWalletsKit;
}
walletKit.ready = false;

function walletSigner(address: string): Signer {
  return {
    address,
    sign: async (txXdr) => {
      const kit = await walletKit();
      const { signedTxXdr } = await kit.signTransaction(txXdr, { networkPassphrase: config.networkPassphrase, address });
      return signedTxXdr;
    },
  };
}

interface SessionValue {
  session: Session;
  role: Role;
  setRole(role: Role): void;
  /** The signer for the current role, or null when signed out. */
  actor: Signer | null;
  signerFor(role: Role): Signer | null;
  connectWallet(): Promise<void>;
  /** Creates a passkey on this device and deploys its account. */
  createPasskeyAccount(name: string, onStep?: (step: PasskeyStep, detail?: string) => void): Promise<string>;
  /** Signs in with a passkey already on (or synced to) this device. */
  signInWithPasskey(): Promise<string>;
  createSandbox(names: Record<Role, string>): Record<Role, LocalAccount>;
  signOut(): void;
}

export type PasskeyStep = "creating" | "deploying" | "done";

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>(loadSession);
  const [role, setRoleState] = useState<Role>(() => (localStorage.getItem("kola.role") as Role | null) ?? "supplier");

  const save = useCallback((next: Session) => {
    if (next.kind === "none") localStorage.removeItem(STORAGE);
    else localStorage.setItem(STORAGE, JSON.stringify(next));
    setSession(next);
  }, []);

  const setRole = useCallback((next: Role) => {
    localStorage.setItem("kola.role", next);
    setRoleState(next);
  }, []);

  const signerFor = useCallback(
    (r: Role): Signer | null => {
      if (session.kind === "wallet") return walletSigner(session.address);
      if (session.kind === "passkey") return { address: session.address, passkey: passkeyAuthenticator(session.credentialId) };
      if (session.kind === "sandbox") return localSigner(session.accounts[r]);
      return null;
    },
    [session],
  );

  const value = useMemo<SessionValue>(
    () => ({
      session,
      role,
      setRole,
      actor: signerFor(role),
      signerFor,
      async connectWallet() {
        const kit = await walletKit();
        const { address } = await kit.authModal();
        save({ kind: "wallet", address });
      },
      async createPasskeyAccount(name, onStep) {
        onStep?.("creating");
        const passkey = await createPasskey(name);
        onStep?.("deploying");
        const { address, hash } = await deployAccount(passkey.publicKey);
        if (name.trim()) directory.setLabel(address, name);
        save({ kind: "passkey", address, credentialId: passkey.credentialId, name: name.trim() });
        onStep?.("done", hash);
        return address;
      },
      async signInWithPasskey() {
        const { credentialId, candidates } = await discoverPasskey();
        for (const candidate of candidates) {
          if (await contractAccountExists(candidate.address)) {
            const name = directory.name(candidate.address) ?? "";
            save({ kind: "passkey", address: candidate.address, credentialId, name });
            return candidate.address;
          }
        }
        throw new KolaError("That passkey has no Kola account yet. Create one instead.");
      },
      createSandbox(names) {
        const make = (): LocalAccount => {
          const kp = Keypair.random();
          return { address: kp.publicKey(), secret: kp.secret() };
        };
        const accounts = { supplier: make(), buyer: make(), funder: make() };
        directory.setLabel(accounts.supplier.address, names.supplier);
        directory.setLabel(accounts.funder.address, names.funder);
        save({ kind: "sandbox", accounts, names });
        return accounts;
      },
      signOut() {
        if (session.kind === "wallet") void walletKit().then((kit) => kit.disconnect());
        save({ kind: "none" });
      },
    }),
    [session, role, setRole, signerFor, save],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession outside SessionProvider");
  return value;
}
