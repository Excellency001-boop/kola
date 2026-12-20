import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { config, links, repoUrl } from "../config";
import { useAccount, useBuyerProfile, useInvoices, useLedger } from "../data/queries";
import { useSession, roles, type Role } from "../wallet/session";
import { useAccountSetup } from "../wallet/setup";
import { formatAmount } from "../lib/money";
import { useNow } from "../lib/useNow";
import { shortAddress } from "../lib/address";
import { Copy, useName } from "../ui/bits";
import { Palette, paletteKey, usePaletteHotkey } from "../ui/Palette";

const OpenPalette = createContext<() => void>(() => {});

const home: Record<Role, string> = { supplier: "/supplier", buyer: "/buyer", funder: "/funder" };
const roleLabel: Record<Role, string> = { supplier: "Supplier", buyer: "Buyer", funder: "Funder" };

function Nav() {
  const { role, actor } = useSession();
  const { data: invoices } = useInvoices();
  const now = useNow();
  const me = actor?.address;
  const toConfirm = invoices?.filter((i) => i.buyer === me && i.status === "Issued").length ?? 0;
  const owed = invoices?.filter((i) => i.buyer === me && (i.status === "Funded" || i.status === "Defaulted")).length ?? 0;
  const mine = invoices?.filter((i) => i.supplier === me).length ?? 0;
  const market = invoices?.filter((i) => i.status === "Confirmed" && i.dueDate > now).length ?? 0;
  const held = invoices?.filter((i) => i.funder === me && i.status !== "Repaid").length ?? 0;

  const item = (to: string, label: string, count?: number, hot?: boolean) => (
    <li key={to}>
      <NavLink to={to} end>
        {label}
        {count ? <span className={`count ${hot ? "hot" : ""}`}>{count}</span> : null}
      </NavLink>
    </li>
  );

  return (
    <ul className="nav">
      {role === "supplier" && [item("/supplier", "Receivables", mine), item("/supplier/new", "New invoice")]}
      {role === "buyer" && [item("/buyer", "To confirm", toConfirm, true), item("/buyer/payables", "Payables", owed)]}
      {role === "funder" && [item("/funder", "Confirmed invoices", market), item("/funder/portfolio", "Portfolio", held)]}
      {item("/activity", "Activity")}
      {item("/buyers", "Buyer records")}
      {item("/verify", "Verify a document")}
    </ul>
  );
}

function AccountBox() {
  const { session, role, actor } = useSession();
  const address = actor?.address ?? null;
  const { data: account } = useAccount(address);
  const { data: profile } = useBuyerProfile(role === "buyer" ? address : null);
  const name = useName(address, role === "buyer" ? profile?.name : null);
  const setup = useAccountSetup(actor);
  if (!address)
    return (
      <div className="acct acct-none">
        <div className="eyebrow">Looking around</div>
        <p>Everything here is read live from the contract. To issue, confirm or fund, open an account: a passkey takes a minute.</p>
        <NavLink to="/" className="btn kola sm">Open an account</NavLink>
      </div>
    );
  const needsSetup = account && !account.contract && (!account.exists || account.kusd === null);
  // A passkey account only needs KUSD, and only to fund or repay.
  const needsKusd = account?.contract && role !== "supplier" && (account.kusd ?? 0n) === 0n;

  return (
    <div className="acct">
      <div className="eyebrow">
        {roleLabel[role]}
        {session.kind === "sandbox" ? " · test account" : session.kind === "passkey" ? " · passkey" : ""}
      </div>
      <div className="acct-name">
        {name ?? (session.kind === "wallet" ? "Your wallet" : session.kind === "passkey" ? "Your passkey account" : shortAddress(address))}
      </div>
      <div className="acct-addr">
        <a href={links.account(address)} target="_blank" rel="noreferrer" title={address}>
          {shortAddress(address)}
        </a>
        <Copy text={address} />
      </div>
      {account && !needsSetup && (
        <div className="acct-bal">
          <span>{formatAmount(account.kusd ?? 0n)} KUSD</span>
          {account.contract ? (
            <span className="muted" title="The Kola relay pays network fees for passkey accounts.">no XLM needed</span>
          ) : (
            <span className="muted">{formatAmount(account.xlm, { decimals: 0 })} XLM</span>
          )}
        </div>
      )}
      {needsKusd && (
        <div className="acct-bal" style={{ display: "block", borderTop: 0, paddingTop: 0 }}>
          <button className="btn sm wide" disabled={!!setup.step} onClick={() => void setup.run(true)}>
            {setup.step ? "Requesting…" : "Get 25,000 test KUSD"}
          </button>
          {setup.error && <div className="note bad" style={{ marginTop: 6 }}>{setup.error}</div>}
        </div>
      )}
      {needsSetup && (
        <div className="acct-bal" style={{ display: "block" }}>
          <div className="note" style={{ marginBottom: 6 }}>
            {setup.step ?? setup.error ?? "This account needs test XLM and a KUSD trustline."}
          </div>
          <button className="btn sm wide" disabled={!!setup.step} onClick={() => void setup.run(role !== "supplier")}>
            {setup.step ? "Working…" : "Set up account"}
          </button>
        </div>
      )}
    </div>
  );
}

function RoleSwitch() {
  const { role, setRole } = useSession();
  const navigate = useNavigate();
  return (
    <div className="roles" role="group" aria-label="Act as">
      {roles.map((r) => (
        <button
          key={r}
          aria-pressed={role === r}
          onClick={() => {
            setRole(r);
            navigate(home[r]);
          }}
        >
          {roleLabel[r]}
        </button>
      ))}
    </div>
  );
}

/** A role screen opened by URL (a shared link, the back button) takes that role. */
function useRoleFromPath() {
  const { role, setRole } = useSession();
  const { pathname } = useLocation();
  const segment = pathname.split("/")[1];
  const pathRole = roles.find((r) => r === segment);
  useEffect(() => {
    if (pathRole && pathRole !== role) setRole(pathRole);
  }, [pathRole, role, setRole]);
}

export function Shell() {
  const { session, signOut } = useSession();
  const navigate = useNavigate();
  const [palette, setPalette] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  usePaletteHotkey(openPalette);
  useRoleFromPath();
  return (
    <OpenPalette.Provider value={openPalette}>
    <div className="app">
      <aside className="rail">
        <NavLink to="/" className="brand">
          <div className="brand-mark" />
          <div className="brand-name">Kola</div>
          <div className="net">TESTNET</div>
        </NavLink>
        <RoleSwitch />
        <AccountBox />
        <Nav />
        <div className="rail-foot">
          Contract{" "}
          <a href={links.account(config.kolaId)} target="_blank" rel="noreferrer">
            <b>{shortAddress(config.kolaId)}</b>
          </a>
          <br />
          WASM <b title={config.wasmSha256}>{config.wasmSha256.slice(0, 6)}…{config.wasmSha256.slice(-4)}</b>
          <br />
          Immutable · no upgrade path
          <br />
          <a href={repoUrl} target="_blank" rel="noreferrer">
            Source on GitHub ↗
          </a>
          {session.kind !== "none" && (
            <>
              <br />
              <button
                onClick={() => {
                  signOut();
                  navigate("/");
                }}
              >
                Sign out
              </button>
            </>
          )}
        </div>
      </aside>
      <div className="main">
        <Outlet />
      </div>
      {palette && <Palette onClose={() => setPalette(false)} />}
    </div>
    </OpenPalette.Provider>
  );
}

function SearchButton() {
  const open = useContext(OpenPalette);
  return (
    <button className="search-btn" onClick={open} title="Search invoices, companies and commands">
      Search <kbd>{paletteKey}</kbd>
    </button>
  );
}

function LedgerPulse() {
  const { data, isError } = useLedger();
  return (
    <div className="ledger" title="Latest testnet ledger seen by this page">
      <i className={isError ? "stale" : ""} />
      {data ? `Ledger ${data.sequence.toLocaleString("en-US")}` : isError ? "RPC unreachable" : "Connecting…"}
    </div>
  );
}

/** A screen inside the shell: crumb bar on top, scrolling content below. */
export function Page({ crumbs, actions, children }: { crumbs: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="bar">
        <div className="crumbs">{crumbs}</div>
        <div className="spacer" />
        {actions}
        <SearchButton />
        <LedgerPulse />
      </div>
      <div className="content">{children}</div>
    </>
  );
}
