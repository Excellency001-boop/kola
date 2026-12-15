// Copies the fictional sample invoices from demo/invoices into public/samples
// with a manifest of their SHA-256 hashes, so the app can offer the matching
// document for each seeded invoice.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const from = new URL("../../demo/invoices/", import.meta.url).pathname;
const to = new URL("../public/samples/", import.meta.url).pathname;
if (!existsSync(from)) {
  // Deployed from web/ alone: the committed copies in public/samples are used.
  console.log("samples: demo/invoices not found, keeping public/samples");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
const manifest = {};
for (const name of readdirSync(from).filter((f) => f.endsWith(".txt")).sort()) {
  const bytes = readFileSync(join(from, name));
  writeFileSync(join(to, name), bytes);
  manifest[createHash("sha256").update(bytes).digest("hex")] = name;
}
writeFileSync(join(to, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`samples: ${Object.keys(manifest).length} documents`);
