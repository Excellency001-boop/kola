import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInvoices } from "../data/queries";
import { localSigner, useSession, type PasskeyStep, type Role } from "../wallet/session";
import { passkeysSupported } from "../passkey/browser";
import { prepareAccount, callSandbox } from "../wallet/setup";
import { kola } from "../contract/kola";
import { toKolaError } from "../contract/errors";
import { formatAmount } from "../lib/money";
import { shortAddress } from "../lib/address";
import { config, links, repoUrl } from "../config";
import { Tape } from "../ui/Tape";

type StepState = "todo" | "doing" | "done" | "failed";
interface Step {
  label: string;
  state: StepState;
  note?: string;
}

const STEPS = [
  "Create three testnet accounts in this browser",
  "Fund with test XLM and add KUSD trustlines",
  "Send test KUSD to buyer and funder",
  "Kola registers your buyer (admin signature)",
  "Buyer accepts its registration (buyer signature)",
];

type Way = "passkey" | "sandbox" | "wallet";
const WAYS: { id: Way; label: string; note: string }[] = [
  { id: "passkey", label: "Passkey", note: "no seed phrase" },
  { id: "sandbox", label: "Test accounts", note: "play all three roles" },
  { id: "wallet", label: "Your wallet", note: "Varial, xBull…" },
];

const roleHome: Record<Role, string> = { supplier: "/supplier/new", buyer: "/buyer", funder: "/funder" };

/**
 * The passkey way in: one prompt to create the passkey, one transaction (paid
 * by the relay) to put its account on Stellar. Signing in on another device
 * finds the account from the passkey's signature.
 */
function PasskeyEntry({ onOpened }: { onOpened(): void }) {
  const { session, createPasskeyAccount, signInWithPasskey, setRole } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [step, setStep] = useState<PasskeyStep | null>(null);
  const [deployHash, setDeployHash] = useState<string | undefined>();
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState<"create" | "sign-in" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = passkeysSupported();
  // Someone already signed in with a passkey sees "Welcome back" instead.
  if (session.kind === "passkey" && !address && !busy)
    return (
      <div className="entry">
        <h2>You&rsquo;re signed in with a passkey</h2>
        <p>Continue above, or sign out inside the app to open a different account on this device.</p>
      </div>
    );

  async function create() {
    setError(null);
    setBusy("create");
    try {
      const made = await createPasskeyAccount(name, (next, detail) => {
        setStep(next);
        if (detail) setDeployHash(detail);
      });
      setAddress(made);
      onOpened();
    } catch (err) {
      setError(toKolaError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function signIn() {
    setError(null);
    setBusy("sign-in");
    try {
      setAddress(await signInWithPasskey());
      setStep("done");
      onOpened();
    } catch (err) {
      setError(toKolaError(err).message);
    } finally {
      setBusy(null);
    }
  }

  const state = (mine: PasskeyStep): StepState => {
    const order: PasskeyStep[] = ["creating", "deploying", "done"];
    if (!step) return "todo";
    if (error && step === mine) return "failed";
    return order.indexOf(step) > order.indexOf(mine) ? "done" : step === mine ? "doing" : "todo";
  };

  return (
    <div className="entry">
      <h2>Open an account with a passkey</h2>
      <p>
        Your fingerprint, face or device PIN signs for an account on Stellar, and the contract checks that signature on every call. Kola&rsquo;s relay pays the network fee and can&rsquo;t sign for you.
      </p>

      {!address && (
        <>
          <div className="field passkey-name">
            <span className="eyebrow">Company name</span>
            <input className="input" value={name} placeholder="Ikeja Print & Pack Ltd" onChange={(e) => setName(e.target.value)} disabled={!!busy} />
          </div>
          <div className="row-actions">
            <button className="btn kola" disabled={!supported || !!busy || !name.trim()} onClick={() => void create()}>
              {busy === "create" ? "Follow your device’s prompt…" : "Create passkey account"}
            </button>
            <button className="btn" disabled={!supported || !!busy} onClick={() => void signIn()}>
              {busy === "sign-in" ? "Waiting for your passkey…" : "I already have one"}
            </button>
          </div>
          {!supported && <p className="note">This browser doesn&rsquo;t support passkeys. Try a recent Chrome, Safari or Edge.</p>}
        </>
      )}

      {step && step !== "done" || (step === "done" && deployHash) ? (
        <ul className="steps">
          <li className={state("creating")}>
            <i />
            <span>Create a passkey on this device</span>
            <span className="mono">{state("creating") === "done" ? "P-256, user-verified" : ""}</span>
          </li>
          <li className={state("deploying")}>
            <i />
            <span>Put your account on Stellar (fee paid by the relay)</span>
            <span className="mono">
              {deployHash ? (
                <a className="link" href={links.tx(deployHash)} target="_blank" rel="noreferrer">tx {deployHash.slice(0, 8)}…</a>
              ) : null}
            </span>
          </li>
        </ul>
      ) : null}

      {error && <p className="bad" style={{ marginTop: 10 }}>{error}</p>}

      {address && (
        <div className="passkey-done">
          <p>
            Account{" "}
            <a className="link mono" href={links.account(address)} target="_blank" rel="noreferrer">{shortAddress(address, 6, 6)}</a>{" "}
            is yours. Continue as
          </p>
          <div className="row-actions">
            {(["supplier", "buyer", "funder"] as Role[]).map((r) => (
              <button
                key={r}
                className={r === "supplier" ? "btn ink" : "btn"}
                onClick={() => {
                  setRole(r);
                  navigate(roleHome[r]);
                }}
              >
                {r[0]!.toUpperCase() + r.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Start() {
  const { session, connectWallet, createSandbox, setRole } = useSession();
  const navigate = useNavigate();
  const { data: invoices } = useInvoices();
  const [names, setNames] = useState<Record<Role, string>>({ supplier: "Ikeja Print & Pack Ltd", buyer: "Apapa Foods Ltd", funder: "Test Capital" });
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passkeyOpened, setPasskeyOpened] = useState(false);
  const [way, setWay] = useState<Way>("passkey");

  const funded = (invoices ?? []).filter((i) => i.fundedAt !== null);
  const volume = funded.reduce((s, i) => s + i.faceValue, 0n);
  const repaid = (invoices ?? []).filter((i) => i.status === "Repaid").length;

  async function runSandbox() {
    setError(null);
    const list: Step[] = STEPS.map((label) => ({ label, state: "todo" }));
    const mark = (i: number, state: StepState, note?: string) => {
      list[i] = { ...list[i]!, state, note };
      setSteps([...list]);
    };
    setSteps([...list]);
    let i = 0;
    try {
      mark(0, "doing");
      const accounts = createSandbox(names);
      mark(0, "done", `${shortAddress(accounts.supplier.address)}, ${shortAddress(accounts.buyer.address)}, ${shortAddress(accounts.funder.address)}`);
      const local = (r: Role) => localSigner(accounts[r]);
      const all: Role[] = ["supplier", "buyer", "funder"];
      i = 1;
      mark(1, "doing");
      await Promise.all(all.map((r) => prepareAccount(local(r), { kusd: false })));
      mark(1, "done");
      i = 2;
      mark(2, "doing");
      for (const r of ["buyer", "funder"] as Role[]) await callSandbox({ action: "send-kusd", address: accounts[r].address });
      mark(2, "done", "25,000 KUSD each");
      i = 3;
      mark(3, "doing");
      const reg = await callSandbox({ action: "onboard-buyer", address: accounts.buyer.address, name: names.buyer });
      mark(3, "done", reg.hash ? `tx ${reg.hash.slice(0, 8)}…` : reg.message);
      i = 4;
      mark(4, "doing");
      const acc = await kola.acceptRegistration(local("buyer"));
      mark(4, "done", `tx ${acc.hash.slice(0, 8)}…`);
    } catch (err) {
      mark(i, "failed");
      setError(toKolaError(err).message);
    }
  }

  const done = steps?.every((s) => s.state === "done");

  return (
    <div className="start">
      <section className="start-l">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark" />
          <div className="brand-name">Kola</div>
          <div className="net" style={{ marginLeft: 10 }}>TESTNET</div>
          <a className="src-link" href={repoUrl} target="_blank" rel="noreferrer">
            Source &amp; how to verify ↗
          </a>
        </div>
        <h1>
          Get paid for your invoice <em>today</em>, because your buyer said so on-chain.
        </h1>
        <p className="lede">
          African suppliers wait 60 to 120 days to be paid by the big companies they sell to. Kola lets the buyer confirm the invoice on Stellar, so a funder can pay the supplier now and collect from the buyer later, in stablecoins, with no one holding the money in between.
        </p>
        <ol className="flow">
          <li><b>Supplier</b><span>issues an invoice to a verified buyer and locks its document hash</span></li>
          <li><b>Buyer</b><span>confirms it from its own wallet; the debt is now acknowledged on-chain</span></li>
          <li><b>Funder</b><span>pays the supplier, say 97%, and takes the claim</span></li>
          <li><b>Buyer</b><span>repays 100% to the funder on the due date, building a public record</span></li>
        </ol>
        <div className="live">
          <div><span className="num">{invoices ? invoices.length : "…"}</span><span className="muted">invoices on the contract</span></div>
          <div><span className="num">{invoices ? formatAmount(volume, { decimals: 0 }) : "…"}</span><span className="muted">KUSD funded</span></div>
          <div><span className="num">{invoices ? repaid : "…"}</span><span className="muted">repaid</span></div>
        </div>
        <Tape rows={5} />
        <p className="note" style={{ marginTop: 14 }}>
          Contract <a className="link mono" href={links.account(config.kolaId)} target="_blank" rel="noreferrer">{shortAddress(config.kolaId, 6, 6)}</a> · immutable · source and tests in the repo
        </p>
      </section>

      <section className="start-r">
        {session.kind !== "none" && !steps && !passkeyOpened && (
          <div className="resume">
            <div>
              <span className="eyebrow">Welcome back</span>
              <p>
              {session.kind === "sandbox"
                ? `Test accounts for ${session.names.supplier}, ${session.names.buyer} and ${session.names.funder}.`
                : session.kind === "passkey"
                  ? `Passkey account ${session.name ? `for ${session.name}, ` : ""}${shortAddress(session.address)}.`
                  : `Wallet ${shortAddress(session.address)}.`}
              </p>
            </div>
            <button className="btn ink" onClick={() => navigate("/supplier")}>Continue →</button>
          </div>
        )}

        <div className="way">
          <div className="way-tabs" role="tablist" aria-label="How to open Kola">
            {WAYS.map((w) => (
              <button key={w.id} role="tab" aria-selected={way === w.id} onClick={() => setWay(w.id)}>
                <span>{w.label}</span>
                <small>{w.note}</small>
              </button>
            ))}
          </div>
          <div className="way-body" role="tabpanel" key={way}>
            {way === "passkey" && <PasskeyEntry onOpened={() => setPasskeyOpened(true)} />}

            {way === "sandbox" && (
              <div className="entry">
                <h2>Play all three parts yourself</h2>
                <p>
                  We create a supplier, a buyer and a funder in this browser, fund them on testnet, and onboard the buyer. About a minute; every step is a real transaction.
                </p>
                {!steps && (
                  <>
                    <div className="party-names">
                      {(["supplier", "buyer", "funder"] as Role[]).map((r) => (
                        <div key={r} className="field">
                          <span className="eyebrow">{r}</span>
                          <input className="input" value={names[r]} onChange={(e) => setNames({ ...names, [r]: e.target.value })} />
                        </div>
                      ))}
                    </div>
                    <button className="btn kola" onClick={() => void runSandbox()}>Create test accounts</button>
                  </>
                )}
                {steps && (
                  <ul className="steps">
                    {steps.map((s) => (
                      <li key={s.label} className={s.state}>
                        <i />
                        <span>{s.label}</span>
                        <span className="mono">{s.note}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {error && <p className="bad" style={{ marginTop: 10 }}>{error} <button className="btn sm" onClick={() => void runSandbox()}>Try again</button></p>}
                {done && (
                  <button className="btn ink" style={{ marginTop: 14 }} onClick={() => { setRole("supplier"); navigate("/supplier/new"); }}>
                    Start as {names.supplier} →
                  </button>
                )}
              </div>
            )}

            {way === "wallet" && (
              <div className="entry">
                <h2>Use your own Stellar wallet</h2>
                <p>Varial (formerly Freighter), xBull, Lobstr, Albedo, Hana and others, on testnet. One address plays whichever role you pick.</p>
                <div className="row-actions">
                  <button
                    className="btn ink"
                    onClick={async () => {
                      try {
                        await connectWallet();
                        navigate("/funder");
                      } catch (err) {
                        setError(toKolaError(err).message);
                      }
                    }}
                  >
                    Connect wallet
                  </button>
                  <button className="btn ghost" onClick={() => navigate("/activity")}>
                    Just look around
                  </button>
                </div>
                {error && <p className="bad" style={{ marginTop: 10 }}>{error}</p>}
              </div>
            )}
          </div>
        </div>

        <Link to="/verify" className="lender">
          <span className="eyebrow">For banks and lenders</span>
          <span className="lender-t">Check that an invoice hasn&rsquo;t been financed already</span>
          <span className="lender-a">Drop the file. The contract answers. No account needed →</span>
        </Link>
      </section>
    </div>
  );
}
