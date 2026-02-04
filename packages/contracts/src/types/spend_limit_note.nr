use aztec::{
    macros::notes::note,
    protocol_types::traits::{Deserialize, Serialize, Packable},
};

/** Mutable note used to track the current spend limit of the escrow */
#[derive(Packable)]
#[note]
#[derive(Eq, Serialize, Deserialize)]
pub struct SpendLimitNote {
    // the current spend limit, decremented with each card transaction
    pub amount: u128,
}
