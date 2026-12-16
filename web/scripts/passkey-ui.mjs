// The passkey flow through the real app, in Chrome.
//
//   node scripts/passkey-ui.mjs [--base URL] [--shots DIR] [--out FILE.md]
//
// Uses the Chrome installed on this machine (no browser download) and its
// WebAuthn virtual authenticator, which creates real passkeys and answers
// with real signatures, the same bytes a phone would send. Three "devices"
// each open a passkey account from the landing page, take one invoice from
// registration to repayment, and then a fourth device, holding the buyer's
// passkey as if synced, signs in and finds the buyer's account from that
// passkey alone. Needs the app running at --base (default: npm run dev).
// --out writes a markdown record with every transaction.
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const BASE = arg("base") ?? "http://localhost:5173";
const SHOTS = arg("shots") ?? (await import("node:os")).tmpdir();
const OUT = arg("out");
const record = [];
const stamp = Date.now().toString(36).slice(-5).toUpperCase();
const pages = [];
process.on("uncaughtException", async (e) => {
  console.log("FAILED:", e.message.split("\n")[0]);
  for (const [n, p] of pages) await p.screenshot({ path: `${SHOTS}/fail-${n}.png` }).catch(() => {});
  process.exit(1);
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
const t0 = Date.now();
const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s] ${m}`);

async function device(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  pages.push([name, page]);
  page.on("pageerror", (e) => console.log(`  [${name} pageerror] ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { name, context, page, cdp, authenticatorId };
}

async function confirmed(page, title) {
  const item = page.locator(".tray-item", { hasText: title }).last();
  await item.waitFor({ timeout: 30_000 });
  await page.waitForFunction(
    (t) => [...document.querySelectorAll(".tray-item")].some((el) => el.textContent.includes(t) && (el.classList.contains("done") || el.classList.contains("failed"))),
    title,
    { timeout: 120_000 },
  );
  const cls = await item.getAttribute("class");
  const text = await item.innerText();
  if (!cls.includes("done")) throw new Error(`${title} failed: ${text}`);
  const href = await item.locator("a").getAttribute("href").catch(() => null);
  log(`✓ ${title}  ${href ?? ""}`);
  record.push({ step: title.replace(/^Issue invoice for$/, "Issue invoice (800 KUSD)"), href });
  return href;
}

async function openAccount(d, company) {
  await d.page.goto(BASE + "/");
  await d.page.getByPlaceholder("Ikeja Print & Pack Ltd").fill(company);
  await d.page.getByRole("button", { name: "Create passkey account" }).click();
  await d.page.getByText("is yours").waitFor({ timeout: 90_000 });
  const session = JSON.parse(await d.page.evaluate(() => localStorage.getItem("kola.session.v1")));
  log(`✓ ${d.name}: passkey account ${session.address}`);
  const deploy = await d.page.locator(".steps a").getAttribute("href").catch(() => null);
  record.push({ step: `Open ${d.name} account from the landing page`, href: deploy });
  return session.address;
}

const S = await device("supplier");
const B = await device("buyer");
const F = await device("funder");
const buyerName = `Virtual Passkey Foods ${stamp}`;

const [sAddr, bAddr, fAddr] = await Promise.all([
  openAccount(S, `Passkey Print ${stamp}`),
  openAccount(B, buyerName),
  openAccount(F, `Passkey Capital ${stamp}`),
]);
await S.page.screenshot({ path: `${SHOTS}/1-created.png` });

// Buyer: onboarding by the desk, then accept with the passkey.
await B.page.getByRole("button", { name: "Buyer" }).click();
await B.page.getByRole("button", { name: "Request onboarding" }).click();
await B.page.getByRole("button", { name: "Accept registration" }).click({ timeout: 90_000 });
await confirmed(B.page, "Accept buyer registration");

// Supplier issues an invoice to that buyer.
await S.page.getByRole("button", { name: "Supplier" }).click();
await S.page.waitForURL("**/supplier/new");
await S.page.reload();
await S.page.locator("label", { hasText: buyerName }).click({ timeout: 60_000 });
await S.page.locator("#amt").fill("800");
await S.page.locator('input[type="file"]').setInputFiles({ name: `INV-${stamp}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`Invoice ${stamp} for ${buyerName}, 800 KUSD`) });
await S.page.getByRole("button", { name: "Issue invoice" }).click();
await confirmed(S.page, "Issue invoice for");
await S.page.waitForURL(/\/invoice\/\d+/, { timeout: 30_000 });
const id = S.page.url().match(/invoice\/(\d+)/)[1];
log(`  invoice #${id}`);
await S.page.screenshot({ path: `${SHOTS}/2-issued.png` });

// Buyer confirms.
await B.page.goto(`${BASE}/invoice/${id}`);
await B.page.getByRole("button", { name: "Confirm", exact: true }).click({ timeout: 60_000 });
await confirmed(B.page, `Confirm`);

// Funder gets test KUSD and funds.
await F.page.getByRole("button", { name: "Funder" }).click();
await F.page.getByRole("button", { name: /Get 25,000 test KUSD/ }).click({ timeout: 60_000 });
await F.page.locator(".acct-bal span", { hasText: /^25,000.00 KUSD$/ }).waitFor({ timeout: 90_000 });
log("✓ funder holds 25,000 KUSD (token contract balance)");
await F.page.goto(`${BASE}/invoice/${id}`);
await F.page.locator("button.btn.kola.wide").click({ timeout: 60_000 });
await confirmed(F.page, "Fund");
await F.page.screenshot({ path: `${SHOTS}/3-funded.png` });

// Buyer gets KUSD and repays.
await B.page.goto(`${BASE}/buyer/payables`);
await B.page.getByRole("button", { name: /Get 25,000 test KUSD/ }).click({ timeout: 60_000 });
await B.page.locator(".acct-bal span", { hasText: /^25,000.00 KUSD$/ }).waitFor({ timeout: 90_000 });
await B.page.goto(`${BASE}/invoice/${id}`);
await B.page.getByRole("button", { name: /^Repay/ }).click({ timeout: 60_000 });
await confirmed(B.page, "Repay");
await B.page.waitForTimeout(3000);
await B.page.screenshot({ path: `${SHOTS}/4-repaid.png`, fullPage: true });

// A new device with the buyer's passkey synced to it, and nothing stored.
const { credentials } = await B.cdp.send("WebAuthn.getCredentials", { authenticatorId: B.authenticatorId });
const N = await device("new device");
for (const credential of credentials) await N.cdp.send("WebAuthn.addCredential", { authenticatorId: N.authenticatorId, credential });
await N.page.goto(BASE + "/");
await N.page.getByRole("button", { name: "I already have one" }).click();
await N.page.getByText("is yours").waitFor({ timeout: 60_000 });
const recovered = JSON.parse(await N.page.evaluate(() => localStorage.getItem("kola.session.v1"))).address;
if (recovered !== bAddr) throw new Error(`new device found ${recovered}, expected ${bAddr}`);
log(`✓ new device signed in to the buyer's account ${recovered}`);
await N.page.screenshot({ path: `${SHOTS}/5-new-device.png` });

if (OUT) {
  const short = (h) => (h ? `[\`${h.split("/").pop().slice(0, 16)}…\`](${h})` : "n/a");
  const acct = (a) => `[\`${a}\`](https://stellar.expert/explorer/testnet/contract/${a})`;
  writeFileSync(
    OUT,
    [
      "# Passkey run through the app",
      "",
      `Produced by \`web/scripts/passkey-ui.mjs\` against ${BASE} on ${new Date().toISOString().slice(0, 10)}. Chrome's WebAuthn virtual authenticator stood in for three phones. It creates real passkeys and returns real WebAuthn signatures, so every button below was pressed in the real UI and every action was signed by a passkey and checked on-chain.`,
      "",
      "| Party | Passkey account |",
      "|---|---|",
      `| Supplier | ${acct(sAddr)} |`,
      `| Buyer | ${acct(bAddr)} |`,
      `| Funder | ${acct(fAddr)} |`,
      "",
      `Invoice #${id}, repaid.`,
      "",
      "| Step | Transaction |",
      "|---|---|",
      ...record.map((r) => `| ${r.step} | ${short(r.href)} |`),
      "",
      `Then a fourth browser, holding only a copy of the buyer's passkey (as if synced to a new phone) and nothing in storage, pressed *I already have one* and was signed in to ${acct(bAddr)}: the public key was recovered from one signature and matched to the account on-chain.`,
      "",
    ].join("\n"),
  );
  log(`wrote ${OUT}`);
}
await browser.close();
log("done");
