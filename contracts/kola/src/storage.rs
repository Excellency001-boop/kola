//! All reads and writes to contract storage live here, so the rest of the
//! contract never touches keys or TTLs directly.

use soroban_sdk::{contracttype, Address, BytesN, Env};

use crate::errors::Error;
use crate::types::{BuyerProfile, BuyerRecord, Config, Invoice};

/// About 5 seconds per ledger.
const DAY_IN_LEDGERS: u32 = 17_280;

/// Keep live entries for ~120 days; top up when under ~90 days remain.
/// Covers the longest typical invoice term plus grace.
const TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = 90 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    Paused,
    NextId,
    Invoice(u64),
    /// Maps a document hash to the live invoice that uses it.
    DocHash(BytesN<32>),
    Buyer(Address),
    BuyerProfile(Address),
}

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn extend_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

// Config

pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
}

pub fn config(env: &Env) -> Config {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .expect("constructor sets config")
}

pub fn set_paused(env: &Env, paused: bool) {
    env.storage().instance().set(&DataKey::Paused, &paused);
}

pub fn is_paused(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::Paused)
        .unwrap_or(false)
}

// Invoices

/// Returns the next invoice id and advances the counter. Ids start at 1.
pub fn next_invoice_id(env: &Env) -> u64 {
    let id = invoice_count(env) + 1;
    env.storage().instance().set(&DataKey::NextId, &id);
    id
}

/// Number of invoices ever created (also the highest id).
pub fn invoice_count(env: &Env) -> u64 {
    env.storage().instance().get(&DataKey::NextId).unwrap_or(0)
}

pub fn set_invoice(env: &Env, invoice: &Invoice) {
    let key = DataKey::Invoice(invoice.id);
    env.storage().persistent().set(&key, invoice);
    extend_persistent(env, &key);
}

pub fn invoice(env: &Env, id: u64) -> Result<Invoice, Error> {
    let key = DataKey::Invoice(id);
    let invoice = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::InvoiceNotFound)?;
    extend_persistent(env, &key);
    Ok(invoice)
}

// Document hashes (double-financing guard)

pub fn invoice_for_doc(env: &Env, doc_hash: &BytesN<32>) -> Option<u64> {
    env.storage()
        .persistent()
        .get(&DataKey::DocHash(doc_hash.clone()))
}

pub fn lock_doc(env: &Env, doc_hash: &BytesN<32>, id: u64) {
    let key = DataKey::DocHash(doc_hash.clone());
    env.storage().persistent().set(&key, &id);
    extend_persistent(env, &key);
}

pub fn release_doc(env: &Env, doc_hash: &BytesN<32>) {
    env.storage()
        .persistent()
        .remove(&DataKey::DocHash(doc_hash.clone()));
}

// Buyer profiles (verified registry)

pub fn buyer_profile(env: &Env, buyer: &Address) -> Option<BuyerProfile> {
    let key = DataKey::BuyerProfile(buyer.clone());
    let profile = env.storage().persistent().get(&key);
    if profile.is_some() {
        extend_persistent(env, &key);
    }
    profile
}

pub fn set_buyer_profile(env: &Env, buyer: &Address, profile: &BuyerProfile) {
    let key = DataKey::BuyerProfile(buyer.clone());
    env.storage().persistent().set(&key, profile);
    extend_persistent(env, &key);
}

// Buyer records

pub fn buyer_record(env: &Env, buyer: &Address) -> BuyerRecord {
    env.storage()
        .persistent()
        .get(&DataKey::Buyer(buyer.clone()))
        .unwrap_or_default()
}

pub fn set_buyer_record(env: &Env, buyer: &Address, record: &BuyerRecord) {
    let key = DataKey::Buyer(buyer.clone());
    env.storage().persistent().set(&key, record);
    extend_persistent(env, &key);
}
