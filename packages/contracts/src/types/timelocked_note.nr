use aztec::{
    macros::notes::note,
    protocol_types::traits::{Deserialize, Serialize, Packable},
};

/** Mutable note used to track proposed spend limit and withdraw amounts subject to timelocks */
#[derive(Packable)]
#[note]
#[derive(Eq, Serialize, Deserialize)]
pub struct TimelockedNote {
    // the proposed spend limit to be set
    pub proposed_spend_limit: u128,
    // the proposed maximum amount the user can withdraw
    pub proposed_withdraw_amount: u128,
}
