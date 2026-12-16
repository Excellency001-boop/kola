//! # Passkey account
//!
//! A Soroban account whose only key is a WebAuthn passkey: the P-256 key held
//! by a phone's secure enclave or a laptop's platform authenticator, unlocked
//! by a fingerprint or face. Anything that calls `require_auth()` on this
//! account's address (Kola's `confirm`, `fund`, `create_invoice`…) is
//! authorised by one passkey prompt.
//!
//! The account holds no XLM and never sends transactions itself. A relayer
//! submits them and pays the network fee; it cannot act for the account,
//! because every call still needs the passkey's signature over that exact
//! invocation.
//!
//! What `__check_auth` verifies, following WebAuthn's
//! [limited verification algorithm](https://www.w3.org/TR/webauthn-2/#clientdatajson-verification):
//! 1. `clientDataJSON` starts with `{"type":"webauthn.get","challenge":"`,
//!    and the challenge is the base64url of the Soroban signature payload.
//!    The passkey therefore signed this authorisation and no other.
//! 2. The authenticator reports the user present and verified (flags UP, UV):
//!    a fingerprint, face or device PIN was used, not just a tap.
//! 3. The P-256 signature over `authenticatorData ‖ SHA-256(clientDataJSON)`
//!    verifies against the stored public key. The host rejects high-S
//!    signatures, so a signature can't be replayed in its malleated form.
//!
//! The account has no admin, no upgrade path and no recovery key. Losing the
//! passkey loses the account; synced passkeys (iCloud Keychain, Google
//! Password Manager) make that unlikely, but it is the trade-off.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

#[cfg(test)]
mod test;

/// What the browser returns from `navigator.credentials.get`, with the
/// signature converted from DER to 64 raw bytes (r ‖ s, low-S).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WebAuthnSignature {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    pub signature: BytesN<64>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// `clientDataJSON` is not a `webauthn.get` response in the standard form.
    InvalidClientData = 1,
    /// The passkey signed something other than this authorisation.
    ChallengeMismatch = 2,
    /// `authenticatorData` is shorter than its fixed 37-byte header.
    InvalidAuthenticatorData = 3,
    /// The authenticator did not verify the user (no biometric or PIN).
    UserNotVerified = 4,
}

#[contracttype]
enum DataKey {
    PublicKey,
}

/// Uncompressed SEC1 P-256 point: 0x04 ‖ x ‖ y.
pub type PublicKey = BytesN<65>;

const CLIENT_DATA_PREFIX: &[u8] = br#"{"type":"webauthn.get","challenge":""#;
/// base64url of 32 bytes, unpadded.
const CHALLENGE_LEN: u32 = 43;
/// rpIdHash (32) ‖ flags (1) ‖ signCount (4).
const AUTH_DATA_MIN_LEN: u32 = 37;
const FLAGS_OFFSET: u32 = 32;
const FLAG_USER_PRESENT: u8 = 0x01;
const FLAG_USER_VERIFIED: u8 = 0x04;

/// Keep the account alive ~120 days, topped up whenever it signs.
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = 90 * DAY_IN_LEDGERS;

#[contract]
pub struct PasskeyAccount;

#[contractimpl]
impl PasskeyAccount {
    /// Binds the account to one passkey's public key. Runs once, at deploy.
    pub fn __constructor(env: Env, public_key: PublicKey) {
        env.storage()
            .instance()
            .set(&DataKey::PublicKey, &public_key);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// The passkey public key this account trusts.
    pub fn public_key(env: Env) -> PublicKey {
        stored_key(&env)
    }
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccount {
    type Signature = WebAuthnSignature;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: WebAuthnSignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        verify_client_data(&env, &signature.client_data_json, &signature_payload)?;
        verify_flags(&signature.authenticator_data)?;

        let mut signed = signature.authenticator_data.clone();
        signed.append(&env.crypto().sha256(&signature.client_data_json).into());
        let digest = env.crypto().sha256(&signed);
        // Panics, failing the authorisation, if the signature doesn't verify.
        env.crypto()
            .secp256r1_verify(&stored_key(&env), &digest, &signature.signature);

        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }
}

fn stored_key(env: &Env) -> PublicKey {
    env.storage()
        .instance()
        .get(&DataKey::PublicKey)
        .expect("constructor sets the key")
}

/// Checks `clientDataJSON` is a `webauthn.get` response whose challenge is
/// this payload. Browsers serialise `type` then `challenge` first, in that
/// order, precisely so verifiers can do this without a JSON parser.
fn verify_client_data(env: &Env, client_data: &Bytes, payload: &Hash<32>) -> Result<(), Error> {
    let prefix_len = CLIENT_DATA_PREFIX.len() as u32;
    let end = prefix_len + CHALLENGE_LEN;
    if client_data.len() <= end
        || client_data.slice(0..prefix_len) != Bytes::from_slice(env, CLIENT_DATA_PREFIX)
    {
        return Err(Error::InvalidClientData);
    }
    let expected = base64url_32(&payload.to_array());
    if client_data.slice(prefix_len..end) != Bytes::from_array(env, &expected)
        || client_data.get(end) != Some(b'"')
    {
        return Err(Error::ChallengeMismatch);
    }
    Ok(())
}

fn verify_flags(authenticator_data: &Bytes) -> Result<(), Error> {
    if authenticator_data.len() < AUTH_DATA_MIN_LEN {
        return Err(Error::InvalidAuthenticatorData);
    }
    let flags = authenticator_data
        .get(FLAGS_OFFSET)
        .ok_or(Error::InvalidAuthenticatorData)?;
    let required = FLAG_USER_PRESENT | FLAG_USER_VERIFIED;
    if flags & required != required {
        return Err(Error::UserNotVerified);
    }
    Ok(())
}

/// Unpadded base64url (RFC 4648 §5) of 32 bytes: always 43 characters.
fn base64url_32(input: &[u8; 32]) -> [u8; 43] {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0u8; 43];
    let mut o = 0;
    // 30 bytes in groups of 3 make 40 characters.
    for chunk in input[..30].as_chunks::<3>().0 {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(chunk[1]) << 8) | u32::from(chunk[2]);
        for shift in [18, 12, 6, 0] {
            out[o] = ALPHABET[((n >> shift) & 63) as usize];
            o += 1;
        }
    }
    // The last 2 bytes make 3 characters.
    let n = (u32::from(input[30]) << 16) | (u32::from(input[31]) << 8);
    for shift in [18, 12, 6] {
        out[o] = ALPHABET[((n >> shift) & 63) as usize];
        o += 1;
    }
    out
}

#[cfg(test)]
pub(crate) fn encode_challenge(payload: &[u8; 32]) -> [u8; 43] {
    base64url_32(payload)
}
