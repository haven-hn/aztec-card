use aztec::{
    macros::notes::note,
    protocol_types::traits::{Deserialize, Serialize, Packable},
};

/** Mutable note used to track the amount spent in the current epoch */
#[derive(Packable)]
#[note]
#[derive(Eq, Serialize, Deserialize)]
pub struct SpentAmountEpochNote {
    // the amount spent in the current epoch, starts at 0 at the start of each epoch
    pub spent_amount: u128,
}
