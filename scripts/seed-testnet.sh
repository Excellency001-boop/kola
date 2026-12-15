#!/usr/bin/env bash
#
# Puts a realistic book of invoices on the public testnet contract, so the web
# app opens on real data. Uses the demo identities kept in your local stellar
# key store (kola-supplier, kola-buyer, kola-funder), which are not in the repo.
#
# Each invoice's document is a file in demo/invoices/: drop one into the web
# app's "Check a copy" box and the hash matches what is on-chain.
#
# Writes deployments/testnet-seed.md with every transaction hash.

set -euo pipefail
export STELLAR_NETWORK=testnet

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KOLA="$(sed -n 's/.*"contract_id": "\(C[A-Z0-9]*\)".*/\1/p' "$ROOT/deployments/testnet.json" | head -1)"
INVOICES="$ROOT/demo/invoices"
OUT="$ROOT/deployments/testnet-seed.md"
UNIT=10000000
DAY=86400

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

ROWS="$(mktemp)"
trap 'rm -f "$ROWS"' EXIT

# Runs a Kola call as $1, prints its return value, records the hash.
kola() {
  local who="$1" label="$2"; shift 2
  local log; log="$(mktemp)"
  local value
  if ! value="$(stellar contract invoke --id "$KOLA" --source "$who" -- "$@" 2>"$log")"; then
    cat "$log" >&2; rm -f "$log"; return 1
  fi
  local hash; hash="$(grep -oE 'tx/[0-9a-f]{64}' "$log" | head -1 | cut -d/ -f2 || true)"
  rm -f "$log"
  printf '| %s | `%s` | [%s…](https://stellar.expert/explorer/testnet/tx/%s) |\n' "$label" "$who" "${hash:0:10}" "$hash" >>"$ROWS"
  printf '  %-44s %s\n' "$label" "${hash:0:16}…" >&2
  echo "$value"
}

SUPPLIER="$(stellar keys address kola-supplier)"
BUYER="$(stellar keys address kola-buyer)"
FUNDER="$(stellar keys address kola-funder)"

# invoice <number> <face in dollars> <ask bps> <days to due>
invoice() {
  local doc="$INVOICES/INV-2026-$1.txt"
  local due=$(( $(date +%s) + $4 * DAY ))
  kola kola-supplier "Issue INV-2026-$1 (\$$2, ${3} bps, net $4)" create_invoice \
    --supplier "$SUPPLIER" --buyer "$BUYER" --face_value "$(( $2 * UNIT ))" \
    --ask_bps "$3" --due_date "$due" --doc_hash "$(sha256 "$doc")" | tr -d '"'
}

echo "Seeding $KOLA" >&2
id=$(invoice 0119 5500 9800 45);  kola kola-buyer "Confirm #$id" confirm --id "$id" >/dev/null
kola kola-funder "Fund #$id" fund --funder "$FUNDER" --id "$id" >/dev/null
kola kola-buyer "Repay #$id" repay --payer "$BUYER" --id "$id" >/dev/null

id=$(invoice 0142 10000 9700 60); kola kola-buyer "Confirm #$id" confirm --id "$id" >/dev/null
kola kola-funder "Fund #$id" fund --funder "$FUNDER" --id "$id" >/dev/null
kola kola-buyer "Repay #$id" repay --payer "$BUYER" --id "$id" >/dev/null

id=$(invoice 0157 4800 9800 30);  kola kola-buyer "Confirm #$id" confirm --id "$id" >/dev/null
kola kola-funder "Fund #$id" fund --funder "$FUNDER" --id "$id" >/dev/null

id=$(invoice 0163 2500 9700 45);  kola kola-buyer "Reject #$id (no matching delivery)" reject --id "$id" >/dev/null

id=$(invoice 0171 7600 9750 75);  kola kola-buyer "Confirm #$id" confirm --id "$id" >/dev/null
id=$(invoice 0174 12500 9650 90); kola kola-buyer "Confirm #$id" confirm --id "$id" >/dev/null
invoice 0180 3150 9800 30 >/dev/null

{
  echo "# Seeded testnet book"
  echo
  echo "Created by \`scripts/seed-testnet.sh\` on $(date -u '+%Y-%m-%d %H:%M UTC') against \`$KOLA\`."
  echo "Supplier \`$SUPPLIER\` (Adeyemi Packaging, fictional), buyer \`$BUYER\` (Mainland Foods, verified), funder \`$FUNDER\`."
  echo "Each invoice's document is in \`demo/invoices/\`; its SHA-256 is the on-chain \`doc_hash\`."
  echo
  echo "| Step | Signed by | Transaction |"
  echo "|---|---|---|"
  cat "$ROWS"
} >"$OUT"
echo "Wrote $OUT" >&2
