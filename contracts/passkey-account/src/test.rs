//! Signatures here are made the way a browser makes them: a P-256 key signs
//! `authenticatorData ‖ SHA-256(clientDataJSON)`, where `clientDataJSON`
//! carries the Soroban payload as its base64url challenge.

extern crate std;

use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use soroban_sdk::{testutils::BytesN as _, Address, Bytes, BytesN, Env, IntoVal, Vec};
use std::{format, vec::Vec as StdVec};

use crate::{encode_challenge, Error, PasskeyAccount, PasskeyAccountClient, WebAuthnSignature};

const RP_ID_HASH: [u8; 32] = [0x49; 32];
const UP_UV: u8 = 0x05;

struct Passkey {
    key: SigningKey,
}

impl Passkey {
    fn new(seed: u8) -> Self {
        Self {
            key: SigningKey::from_bytes(&[seed; 32].into()).unwrap(),
        }
    }

    fn public_key(&self, env: &Env) -> BytesN<65> {
        let point = self.key.verifying_key().to_encoded_point(false);
        BytesN::from_array(env, point.as_bytes().try_into().unwrap())
    }

    /// What `navigator.credentials.get` returns for this challenge.
    fn assert(&self, env: &Env, payload: &BytesN<32>, flags: u8, kind: &str) -> WebAuthnSignature {
        let challenge = encode_challenge(&payload.to_array());
        let client_data = format!(
            r#"{{"type":"{kind}","challenge":"{}","origin":"https://kola-brown.vercel.app","crossOrigin":false}}"#,
            core::str::from_utf8(&challenge).unwrap()
        );
        let mut auth_data = StdVec::from(RP_ID_HASH);
        auth_data.push(flags);
        auth_data.extend_from_slice(&[0, 0, 0, 7]);

        let client_data = Bytes::from_slice(env, client_data.as_bytes());
        let auth_data = Bytes::from_slice(env, &auth_data);
        let signature = self.sign(env, &auth_data, &client_data);
        WebAuthnSignature {
            authenticator_data: auth_data,
            client_data_json: client_data,
            signature,
        }
    }

    fn sign(&self, env: &Env, auth_data: &Bytes, client_data: &Bytes) -> BytesN<64> {
        let mut message: StdVec<u8> = auth_data.iter().collect();
        message.extend_from_slice(&env.crypto().sha256(client_data).to_array());
        let signature: Signature = self.key.sign(&message);
        let signature = signature.normalize_s().unwrap_or(signature);
        BytesN::from_array(env, &signature.to_bytes().into())
    }
}

fn setup(passkey: &Passkey) -> (Env, Address) {
    let env = Env::default();
    let id = env.register(PasskeyAccount, (passkey.public_key(&env),));
    (env, id)
}

fn check(
    env: &Env,
    account: &Address,
    payload: &BytesN<32>,
    sig: &WebAuthnSignature,
) -> Result<(), Option<Error>> {
    env.try_invoke_contract_check_auth::<Error>(account, payload, sig.into_val(env), &Vec::new(env))
        .map_err(|err| err.ok())
}

#[test]
fn accepts_a_passkey_signature_over_the_payload() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let sig = passkey.assert(&env, &payload, UP_UV, "webauthn.get");
    assert_eq!(check(&env, &account, &payload, &sig), Ok(()));
}

#[test]
fn stores_the_public_key() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let client = PasskeyAccountClient::new(&env, &account);
    assert_eq!(client.public_key(), passkey.public_key(&env));
}

#[test]
fn rejects_a_signature_made_for_another_authorisation() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let signed_for = BytesN::random(&env);
    let sig = passkey.assert(&env, &signed_for, UP_UV, "webauthn.get");
    let other = BytesN::random(&env);
    assert_eq!(
        check(&env, &account, &other, &sig),
        Err(Some(Error::ChallengeMismatch))
    );
}

#[test]
fn rejects_another_passkey() {
    let owner = Passkey::new(7);
    let (env, account) = setup(&owner);
    let payload = BytesN::random(&env);
    let sig = Passkey::new(8).assert(&env, &payload, UP_UV, "webauthn.get");
    assert!(check(&env, &account, &payload, &sig).is_err());
}

#[test]
fn rejects_tampered_authenticator_data() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let mut sig = passkey.assert(&env, &payload, UP_UV, "webauthn.get");
    sig.authenticator_data.set(36, 8); // bump the signature counter after signing
    assert!(check(&env, &account, &payload, &sig).is_err());
}

#[test]
fn rejects_tampered_client_data() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let mut sig = passkey.assert(&env, &payload, UP_UV, "webauthn.get");
    let last = sig.client_data_json.len() - 2;
    sig.client_data_json.set(last, b'u'); // "crossOrigin":false → fause
    assert!(check(&env, &account, &payload, &sig).is_err());
}

#[test]
fn requires_user_verification() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let present_only = passkey.assert(&env, &payload, 0x01, "webauthn.get");
    assert_eq!(
        check(&env, &account, &payload, &present_only),
        Err(Some(Error::UserNotVerified))
    );
}

#[test]
fn rejects_registration_responses() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let sig = passkey.assert(&env, &payload, UP_UV, "webauthn.create");
    assert_eq!(
        check(&env, &account, &payload, &sig),
        Err(Some(Error::InvalidClientData))
    );
}

#[test]
fn rejects_short_authenticator_data() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let mut sig = passkey.assert(&env, &payload, UP_UV, "webauthn.get");
    sig.authenticator_data = sig.authenticator_data.slice(0..36);
    assert_eq!(
        check(&env, &account, &payload, &sig),
        Err(Some(Error::InvalidAuthenticatorData))
    );
}

#[test]
fn rejects_the_high_s_twin_of_a_valid_signature() {
    let passkey = Passkey::new(7);
    let (env, account) = setup(&passkey);
    let payload = BytesN::random(&env);
    let mut sig = passkey.assert(&env, &payload, UP_UV, "webauthn.get");
    let low = Signature::from_slice(&sig.signature.to_array()).unwrap();
    let high = Signature::from_scalars(low.r(), -*low.s()).unwrap();
    sig.signature = BytesN::from_array(&env, &high.to_bytes().into());
    assert!(check(&env, &account, &payload, &sig).is_err());
}

#[test]
fn challenge_is_unpadded_base64url() {
    let bytes: [u8; 32] = core::array::from_fn(|i| i as u8);
    assert_eq!(
        &encode_challenge(&bytes),
        b"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
    );
    assert_eq!(
        &encode_challenge(&[0xff; 32]),
        b"__________________________________________8"
    );
}
