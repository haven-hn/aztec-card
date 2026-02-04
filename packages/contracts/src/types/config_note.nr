use aztec::{
    macros::notes::note,
    protocol_types::{
        address::AztecAddress,
        traits::{Deserialize, Serialize, Packable},
    },
};
use std::embedded_curve_ops::EmbeddedCurvePoint;

/**
 * Static configuration of a Card Escrow contract. Sets commonly used variables
 * in a single note to reduce slot usage. Is immutable after contract constructor
 * is called.
 */
#[derive(Packable)]
#[note]
#[derive(Eq, Serialize, Deserialize)]
pub struct ConfigNote {
    // the ARC20 token that the operator will debit to pay for card usage
    pub token_address: AztecAddress,
    // the user who deposits funds and spends via the card
    pub user_address: AztecAddress,
    // the operator who issues the card and debits from the escrow when the card is used
    pub operator_address: AztecAddress,
    // the operator's schnorr pubkey, used to privately authorize otherwise contentious functions
    pub operator_pubkey_x: Field,
    pub operator_pubkey_y: Field,
}

impl ConfigNote {
    /** Return the operator's schnorr pubkey in the expected type for verification */
    pub fn operator_schnorr_pubkey(self) -> EmbeddedCurvePoint {
        EmbeddedCurvePoint {
            x: self.operator_pubkey_x,
            y: self.operator_pubkey_y,
            is_infinite: false
        }
    }
}
