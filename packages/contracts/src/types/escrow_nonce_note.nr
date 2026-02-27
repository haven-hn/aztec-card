use aztec::{
    macros::notes::note,
    protocol::traits::{Deserialize, Serialize, Packable},
};

#[derive(Packable)]
#[note]
#[derive(Eq, Serialize, Deserialize)]
pub struct EscrowNonceNote {
    pub nonce: Field,
}
