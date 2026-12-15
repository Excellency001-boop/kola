use soroban_sdk::{contracttype, Address, BytesN, String};

/// Basis points in 100%.
pub const BPS_DENOMINATOR: u32 = 10_000;

/// Highest protocol fee the admin can set: 5% of face value.
pub const MAX_FEE_BPS: u32 = 500;

/// Lowest ask a supplier can set: 50% of face value. Anything below is
/// almost certainly a mistake, not a discount.
pub const MIN_ASK_BPS: u32 = 5_000;

/// Where an invoice is in its life.
///
/// ```text
/// Issued ─confirm─► Confirmed ─fund─► Funded ─repay─► Repaid
///   │                  │                │
///   └─reject─► Rejected └─cancel─► Cancelled
///                                       └─(due + grace)─► Defaulted ─repay─► Repaid
/// ```
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    /// Registered by the supplier, waiting for the buyer.
    Issued,
    /// The buyer has acknowledged the debt on-chain.
    Confirmed,
    /// A funder has paid the supplier early and now holds the claim.
    Funded,
    /// The buyer (or anyone on their behalf) paid the face value to the funder.
    Repaid,
    /// The buyer disputed the invoice.
    Rejected,
    /// The supplier withdrew the invoice before it was funded.
    Cancelled,
    /// Unpaid after the due date plus the grace period.
    Defaulted,
}

/// One receivable: a supplier's claim on a buyer.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub id: u64,
    pub supplier: Address,
    pub buyer: Address,
    /// Amount the buyer owes at maturity, in token base units.
    pub face_value: i128,
    /// Share of face value the supplier accepts to be paid now, in bps.
    pub ask_bps: u32,
    /// Unix timestamp (seconds) the buyer must pay by.
    pub due_date: u64,
    /// SHA-256 of the invoice document. The document itself stays off-chain.
    pub doc_hash: BytesN<32>,
    pub status: Status,
    /// Who holds the claim once funded.
    pub funder: Option<Address>,
    pub created_at: u64,
    pub confirmed_at: Option<u64>,
    pub funded_at: Option<u64>,
    /// When it reached Repaid, Rejected, Cancelled or Defaulted.
    pub closed_at: Option<u64>,
}

/// Longest company name and registration number a profile may hold.
pub const MAX_NAME_LEN: u32 = 80;
pub const MAX_REGISTRATION_LEN: u32 = 32;

/// Where a buyer is in onboarding.
///
/// ```text
/// register_buyer (admin) ─► Pending ─accept_registration (buyer)─► Verified
///                                                          suspend_buyer ─► Suspended
/// ```
/// Registering again (to correct details or to reinstate) resets to Pending,
/// so the buyer must accept the new details.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BuyerStatus {
    /// Details recorded by the admin; the buyer has not yet accepted them.
    Pending,
    /// The buyer signed from this address: the company controls it.
    Verified,
    /// Cannot be named on new invoices, confirm, or be funded against.
    /// Can always repay.
    Suspended,
}

/// Who a buyer address belongs to. Checked off-chain by the admin (later, a
/// KYB partner); proven on-chain by the buyer's own acceptance.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyerProfile {
    /// Legal company name, e.g. "Mainland Foods Ltd".
    pub name: String,
    /// Company registration number, e.g. a CAC RC number in Nigeria.
    pub registration_id: String,
    /// ISO 3166-1 alpha-2 country code, e.g. "NG".
    pub country: String,
    pub status: BuyerStatus,
    pub registered_at: u64,
    pub verified_at: Option<u64>,
}

/// A buyer's repayment history, built only from what happened on-chain.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct BuyerRecord {
    /// Invoices the buyer acknowledged.
    pub confirmed: u32,
    /// Invoices the buyer rejected.
    pub rejected: u32,
    pub repaid_on_time: u32,
    /// Paid after the due date, including after a default.
    pub repaid_late: u32,
    /// Times an invoice was marked defaulted. Never decreases.
    pub defaulted: u32,
    /// Total face value repaid, in token base units.
    pub volume_repaid: i128,
}

/// Protocol settings, set at deploy and changeable only by the admin.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    /// The stablecoin every invoice settles in.
    pub token: Address,
    /// Receives the protocol fee when an invoice is funded.
    pub treasury: Address,
    /// Fee on face value, taken from the supplier's advance.
    pub fee_bps: u32,
    /// Seconds after the due date before an invoice can be marked defaulted.
    pub grace_period: u64,
}

/// What a funder pays and who receives it, for a given invoice.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundingQuote {
    /// Total the funder pays.
    pub price: i128,
    /// Part of the price that goes to the treasury.
    pub fee: i128,
    /// Part of the price that goes to the supplier.
    pub supplier_receives: i128,
    /// What the funder receives at repayment.
    pub face_value: i128,
}
