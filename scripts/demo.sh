#!/usr/bin/env bash
#
# Runs Kola end to end on Stellar testnet and prints every transaction hash.
#
# Everything is created fresh for this run: accounts (funded by friendbot), a
# test dollar (KUSD) and its own Kola contract. Nothing is reused from earlier
# runs, so the hashes this prints are evidence you produced yourself.
#
# Keys live in a temporary folder and are deleted at the end. They are testnet
# keys with no real value.
#
# This instance uses a 20-second grace period (production default: 7 days) and
# one invoice due in three minutes, so a default can be shown in one sitting.
#
# Usage: scripts/demo.sh            (or: make demo)
# Needs: stellar-cli 30+, Rust (to build the contract), curl.

set -euo pipefail

NETWORK=testnet
UNIT=10000000          # KUSD has 7 decimal places
DEMO_GRACE=20          # seconds
FEE_BPS=50             # 0.5%
DAY=86400

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WASM="$ROOT/target/wasm32v1-none/release/kola.wasm"
INVOICES="$ROOT/demo/invoices"
OUT="$ROOT/demo-output.md"

# Throwaway key store and network for every stellar call in this script.
CFG="$(mktemp -d)"
LOG="$CFG/last.log"
# Rows for the summary table. A file, not an array: tx often runs in $(...).
ROWS="$CFG/rows.md"
trap 'rm -rf "$CFG"' EXIT
export XDG_CONFIG_HOME="$CFG"
export STELLAR_NETWORK="$NETWORK"


# ----- helpers --------------------------------------------------------------

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
dim()  { printf '\033[2m%s\033[0m\n' "$*"; }
fail() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

addr() { stellar keys address "$1"; }

usd() { awk -v v="$1" -v u="$UNIT" 'BEGIN { printf "$%.2f", v / u }'; }

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Friendbot is occasionally slow; retry before giving up.
new_account() {
  stellar keys generate "$1" >/dev/null 2>&1
  for attempt in 1 2 3 4 5; do
    if stellar keys fund "$1" >/dev/null 2>&1; then return 0; fi
    sleep $((attempt * 2))
  done
  fail "friendbot could not fund $1"
}

# tx LABEL STELLAR_ARGS...
# Sends a transaction, records its hash, and prints the call's return value.
tx() {
  local label="$1"; shift
  local value hash
  if ! value="$(stellar "$@" 2>"$LOG")"; then
    cat "$LOG" >&2
    fail "$label failed"
  fi
  # Contract calls print an explorer link; classic operations print only
  # "Signing transaction: <hash>". Accept either.
  hash="$(grep -oE '(tx/|transaction: )[0-9a-f]{64}' "$LOG" | tail -1 | grep -oE '[0-9a-f]{64}' || true)"
  [ -n "$hash" ] || fail "$label: no transaction hash in CLI output"
  printf '  %-40s %s\n' "$label" "$hash" >&2
  echo "| $label | [\`${hash:0:16}…\`](https://stellar.expert/explorer/testnet/tx/$hash) |" >>"$ROWS"
  printf '%s' "$value"
}

# refuse LABEL PATTERN STELLAR_ARGS...
# Runs a call that must be refused, and checks the reason matches PATTERN.
refuse() {
  local label="$1" pattern="$2"; shift 2
  local reason
  if stellar "$@" >/dev/null 2>"$LOG"; then
    fail "$label was accepted but should have been refused"
  fi
  reason="$(grep -oE "$pattern" "$LOG" | head -1 || true)"
  [ -n "$reason" ] || { cat "$LOG" >&2; fail "$label refused for the wrong reason"; }
  printf '  %-40s refused: %s\n' "$label" "$reason" >&2
  echo "| $label | refused: \`$reason\` |" >>"$ROWS"
}

# Kola calls: SOURCE is the identity that signs.
kola_tx()     { local label="$1" source="$2"; shift 2
                tx "$label" contract invoke --id "$KOLA" --source "$source" -- "$@"; }
kola_refuse() { local label="$1" pattern="$2" source="$3"; shift 3
                refuse "$label" "$pattern" contract invoke --id "$KOLA" --source "$source" -- "$@"; }
kola_read()   { stellar contract invoke --id "$KOLA" --source admin --send=no -- "$@" 2>/dev/null; }
balance()     { stellar contract invoke --id "$TOKEN" --source admin --send=no -- \
                  balance --id "$1" 2>/dev/null | tr -d '"'; }

# ----- setup ----------------------------------------------------------------

command -v stellar >/dev/null || fail "stellar-cli not found: https://developers.stellar.org/docs/tools/cli"

bold "Building the contract"
command -v cargo >/dev/null || fail "Rust not found: https://rustup.rs"
if ! (cd "$ROOT" && stellar contract build) >"$LOG" 2>&1; then
  cat "$LOG" >&2
  fail "contract build failed"
fi
dim "  $(basename "$WASM"): $(wc -c <"$WASM" | tr -d ' ') bytes"

bold "Creating fresh testnet accounts"
for who in admin issuer treasury supplier buyer funder stranger; do
  new_account "$who"
  dim "  $(printf '%-9s' "$who") $(addr "$who")"
done

bold "Issuing a test dollar (KUSD) and its Soroban contract"
ASSET="KUSD:$(addr issuer)"
TOKEN="$(tx "Deploy KUSD asset contract" contract asset deploy --asset "$ASSET" --source issuer)"
for who in treasury supplier buyer funder; do
  tx "Trustline: $who" tx new change-trust --source "$who" --line "$ASSET" >/dev/null
done
tx "Mint 20,000 KUSD to buyer" contract invoke --id "$TOKEN" --source issuer -- \
  mint --to "$(addr buyer)" --amount $((20000 * UNIT)) >/dev/null
tx "Mint 20,000 KUSD to funder" contract invoke --id "$TOKEN" --source issuer -- \
  mint --to "$(addr funder)" --amount $((20000 * UNIT)) >/dev/null

bold "Deploying Kola"
KOLA="$(tx "Deploy Kola" contract deploy --wasm "$WASM" --source admin -- \
  --admin "$(addr admin)" --token "$TOKEN" --treasury "$(addr treasury)" \
  --fee_bps "$FEE_BPS" --grace_period "$DEMO_GRACE")"
dim "  contract $KOLA"

SUPPLIER="$(addr supplier)"; BUYER="$(addr buyer)"; FUNDER="$(addr funder)"

bold "Onboarding the buyer"
kola_tx "Admin registers Mainland Foods Ltd" admin register_buyer --buyer "$BUYER" \
  --name "Mainland Foods Ltd" --registration_id "RC 0000000 (demo)" --country NG >/dev/null
kola_tx "Buyer accepts, proving it holds the key" buyer accept_registration --buyer "$BUYER" >/dev/null

# ----- 1. the happy path ----------------------------------------------------

bold "1. A \$10,000 invoice, financed and repaid on time"
DOC1="$(sha256 "$INVOICES/INV-2026-0142.txt")"
dim "  INV-2026-0142.txt  sha256 $DOC1"
ID1="$(kola_tx "Supplier registers INV-0142" supplier create_invoice \
  --supplier "$SUPPLIER" --buyer "$BUYER" --face_value $((10000 * UNIT)) \
  --ask_bps 9700 --due_date $(( $(date +%s) + 60 * DAY )) --doc_hash "$DOC1")"
kola_tx "Buyer confirms INV-0142" buyer confirm --id "$ID1" >/dev/null
kola_tx "Funder buys INV-0142 at 97%" funder fund --funder "$FUNDER" --id "$ID1" >/dev/null
dim "  supplier received $(usd "$(balance "$SUPPLIER")"), treasury $(usd "$(balance "$(addr treasury)")")"
kola_tx "Buyer repays INV-0142" buyer repay --payer "$BUYER" --id "$ID1" >/dev/null

# ----- 2. fraud guards and a dispute ---------------------------------------

bold "2. Fraud guards, then the buyer disputes an invoice"
# The supplier invents a "buyer" wallet it controls, to confirm its own invoice.
DOC3="$(sha256 "$INVOICES/INV-2026-0163.txt")"
kola_refuse "Invoice naming a made-up buyer wallet" 'Error\(Contract, #16\)' supplier create_invoice \
  --supplier "$SUPPLIER" --buyer "$(addr stranger)" --face_value $((2500 * UNIT)) \
  --ask_bps 9800 --due_date $(( $(date +%s) + 45 * DAY )) --doc_hash "$DOC3"
kola_refuse "Same document registered again" 'Error\(Contract, #14\)' supplier create_invoice \
  --supplier "$SUPPLIER" --buyer "$BUYER" --face_value $((10000 * UNIT)) \
  --ask_bps 9700 --due_date $(( $(date +%s) + 30 * DAY )) --doc_hash "$DOC1"

ID3="$(kola_tx "Supplier registers INV-0163" supplier create_invoice \
  --supplier "$SUPPLIER" --buyer "$BUYER" --face_value $((2500 * UNIT)) \
  --ask_bps 9800 --due_date $(( $(date +%s) + 45 * DAY )) --doc_hash "$DOC3")"
kola_refuse "Funding before the buyer confirms" 'Error\(Contract, #21\)' funder fund --funder "$FUNDER" --id "$ID3"
# The contract demands the buyer's own signature, so a stranger cannot even
# build a valid transaction. (The on-chain side is covered by unit tests.)
kola_refuse "Stranger confirms in the buyer's place" "Missing signing key for account $BUYER" \
  stranger confirm --id "$ID3"
kola_tx "Buyer rejects INV-0163" buyer reject --id "$ID3" >/dev/null
kola_refuse "Funding a rejected invoice" 'Error\(Contract, #21\)' funder fund --funder "$FUNDER" --id "$ID3"

# ----- 3. a default, then a late repayment ----------------------------------

# Due in a few minutes, so the default happens within the demo. Confirm and
# fund straight away: a matured invoice can no longer be funded (#22).
DEFAULT_DUE_IN=180

bold "3. A default, then a late repayment"
DOC2="$(sha256 "$INVOICES/INV-2026-0157.txt")"
ID2="$(kola_tx "Supplier registers INV-0157" supplier create_invoice \
  --supplier "$SUPPLIER" --buyer "$BUYER" --face_value $((4800 * UNIT)) \
  --ask_bps 9800 --due_date $(( $(date +%s) + DEFAULT_DUE_IN )) --doc_hash "$DOC2")"
kola_tx "Buyer confirms INV-0157" buyer confirm --id "$ID2" >/dev/null
kola_tx "Funder buys INV-0157 at 98%" funder fund --funder "$FUNDER" --id "$ID2" >/dev/null
DUE2="$(kola_read invoice --id "$ID2" | grep -oE '"due_date":[0-9]+' | cut -d: -f2)"
kola_refuse "Default before due date + grace" 'Error\(Contract, #23\)' stranger mark_defaulted --id "$ID2"
WAIT=$(( DUE2 + DEMO_GRACE + 10 - $(date +%s) ))
if [ "$WAIT" -gt 0 ]; then dim "  waiting ${WAIT}s for the due date and grace period to pass"; sleep "$WAIT"; fi
kola_tx "Anyone marks INV-0157 defaulted" stranger mark_defaulted --id "$ID2" >/dev/null
kola_tx "Buyer repays INV-0157 late" buyer repay --payer "$BUYER" --id "$ID2" >/dev/null

# ----- results --------------------------------------------------------------

bold "Results"
RECORD="$(kola_read buyer_record --buyer "$BUYER")"
dim "  buyer record    $RECORD"
dim "  supplier        $(usd "$(balance "$SUPPLIER")")"
dim "  funder          $(usd "$(balance "$FUNDER")")  (started with \$20,000.00)"
dim "  treasury        $(usd "$(balance "$(addr treasury)")")"
dim "  kola contract   $(usd "$(balance "$KOLA")")  (never holds funds)"

{
  echo "# Kola demo run, $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo
  echo "- Network: Stellar testnet"
  echo "- Kola contract: [\`$KOLA\`](https://stellar.expert/explorer/testnet/contract/$KOLA)"
  echo "- KUSD asset contract: [\`$TOKEN\`](https://stellar.expert/explorer/testnet/contract/$TOKEN)"
  echo "- Buyer record at the end: \`$RECORD\`"
  echo
  echo "| Step | Transaction |"
  echo "|---|---|"
  cat "$ROWS"
} >"$OUT"

echo
bold "Done. Every hash above is a real testnet transaction."
dim "  Table with explorer links written to $(basename "$OUT")"
