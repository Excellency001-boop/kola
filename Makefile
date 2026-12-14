.PHONY: build test fmt lint check demo

build:
	stellar contract build

test:
	cargo test

fmt:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --all-targets -- -D warnings

check: lint test build

# Full lifecycle on testnet with fresh accounts; prints every tx hash.
demo: build
	./scripts/demo.sh
