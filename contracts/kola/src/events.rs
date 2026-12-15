//! Events emitted on every state change. The web app builds its activity
//! feed and history from these, so there is no backend or indexer.

use soroban_sdk::{contractevent, Address, BytesN, String};

#[contractevent]
pub struct InvoiceCreated {
    #[topic]
    pub id: u64,
    #[topic]
    pub supplier: Address,
    #[topic]
    pub buyer: Address,
    pub face_value: i128,
    pub ask_bps: u32,
    pub due_date: u64,
    pub doc_hash: BytesN<32>,
}

#[contractevent]
pub struct InvoiceConfirmed {
    #[topic]
    pub id: u64,
    #[topic]
    pub buyer: Address,
}

#[contractevent]
pub struct InvoiceRejected {
    #[topic]
    pub id: u64,
    #[topic]
    pub buyer: Address,
}

#[contractevent]
pub struct InvoiceCancelled {
    #[topic]
    pub id: u64,
    #[topic]
    pub supplier: Address,
}

#[contractevent]
pub struct InvoiceFunded {
    #[topic]
    pub id: u64,
    #[topic]
    pub funder: Address,
    pub price: i128,
    pub fee: i128,
    pub supplier_receives: i128,
}

#[contractevent]
pub struct InvoiceRepaid {
    #[topic]
    pub id: u64,
    #[topic]
    pub payer: Address,
    pub funder: Address,
    pub amount: i128,
    pub on_time: bool,
}

#[contractevent]
pub struct InvoiceDefaulted {
    #[topic]
    pub id: u64,
    #[topic]
    pub buyer: Address,
}

#[contractevent]
pub struct BuyerRegistered {
    #[topic]
    pub buyer: Address,
    pub name: String,
    pub registration_id: String,
    pub country: String,
}

#[contractevent]
pub struct BuyerVerified {
    #[topic]
    pub buyer: Address,
}

#[contractevent]
pub struct BuyerSuspended {
    #[topic]
    pub buyer: Address,
}

#[contractevent]
pub struct ConfigUpdated {
    pub fee_bps: u32,
    pub treasury: Address,
    pub grace_period: u64,
}

#[contractevent]
pub struct PauseChanged {
    pub paused: bool,
}
