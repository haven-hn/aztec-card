use aztec::{
    oracle::random::random,
    protocol_types::address::AztecAddress,
    test::helpers::test_environment::TestEnvironment,
};
use crate::{
    CardEscrow,
    types::{
        config_note::ConfigNote,
        timelock::Timelock,
        timelocked_note::TimelockedNote
    },
    test::utils::token::private_transfer_authwit
};

// NOTE: ALL OF THESE FUNCTIONS WRAP FUNCTIONS IN `CardEscrow`
//       TO AUTOMATE IMPERSONATION AND BLOCK ADVANCEMENT. CODE
//       COMMENTING IS LEFT TO THAT FILE AS IT IS REDUNDANT HERE.

// Epoch computation: uses the TestEnvironment to get the current timestamp
pub unconstrained fn compute_epoch(env: TestEnvironment) -> Field {
    let current_timestamp = env.public_context(|context| context.timestamp());
    Field::from(current_timestamp / CardEscrow::EPOCH_LENGTH)
}

pub unconstrained fn deposit(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress,
    token_address: AztecAddress,
    amount: u128,
    malicious_authwit: bool
) {
    // add transfer authwit
    // Safety: random() is only used for testing nonce generation
    let mut nonce = random();
    private_transfer_authwit(
        env,
        token_address,
        card_escrow_address,
        user_address,
        amount,
        nonce
    );

    // increment nonce to make authwit invalid
    if malicious_authwit {
        nonce = nonce + 1;
    }

    // call deposit
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).deposit(amount, nonce)
    );
}

pub unconstrained fn spend(
    env: TestEnvironment,
    operator_address: AztecAddress,
    card_escrow_address: AztecAddress,
    amount: u128,
    epoch: Field,
) {
    env.call_private(
        operator_address,
        CardEscrow::at(card_escrow_address).spend(amount, epoch)
    );
}

pub unconstrained fn prepare_forced_withdrawal(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress,
    amount: u128
) {
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).prepare_forced_withdrawal(amount)
    );
}

pub unconstrained fn finalize_forced_withdrawal(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress,
    amount: u128
) {
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).finalize_forced_withdrawal(amount)
    );
}

pub unconstrained fn prepare_forced_spend_limit_change(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress,
    new_spend_limit: u128
) {
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).prepare_forced_spend_limit_change(new_spend_limit)
    );
}

pub unconstrained fn finalize_forced_spend_limit_change(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress
) {
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).finalize_forced_spend_limit_change()
    );
}

pub unconstrained fn cancel_timelocks(
    env: TestEnvironment,
    user_address: AztecAddress,
    card_escrow_address: AztecAddress,
    cancel_spend_limit: bool,
    cancel_withdrawal: bool
) {
    env.call_private(
        user_address,
        CardEscrow::at(card_escrow_address).cancel_timelocks(cancel_spend_limit, cancel_withdrawal)
    );
}

pub unconstrained fn get_config(
    env: TestEnvironment,
    escrow_address: AztecAddress
) -> ConfigNote {
    env.simulate_utility(CardEscrow::at(escrow_address).get_config())
}

pub unconstrained fn get_spend_limit(
    env: TestEnvironment,
    escrow_address: AztecAddress
) -> u128 {
    env.simulate_utility(CardEscrow::at(escrow_address).get_spend_limit())
}

pub unconstrained fn get_timelocks_private(
    env: TestEnvironment,
    card_escrow_address: AztecAddress
) -> TimelockedNote {
    env.simulate_utility(CardEscrow::at(card_escrow_address).get_timelocks_private())
}

pub unconstrained fn get_timelocks_public(
    env: TestEnvironment,
    card_escrow_address: AztecAddress,
) -> Timelock {
    env.public_context_at(card_escrow_address, |context| {
        let timelocks_slot = CardEscrow::storage_layout().timelocks.slot;
        let timelock: Timelock = context.storage_read(timelocks_slot);
        timelock
    })
}
