use soroban_sdk::contracterror;

/// Every way a Kola call can fail. Codes are stable: clients map on them.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    // Setup and admin: 1-9
    InvalidFee = 1,
    Paused = 2,

    // Invoice input: 10-19
    InvalidAmount = 10,
    InvalidAskRate = 11,
    DueDateInPast = 12,
    SameParty = 13,
    DuplicateDocument = 14,
    AmountTooLarge = 15,
    BuyerNotVerified = 16,
    InvalidProfile = 17,

    // Lifecycle: 20-29
    InvoiceNotFound = 20,
    InvalidStatus = 21,
    InvoiceMatured = 22,
    GracePeriodActive = 23,
    BuyerNotFound = 24,
}
