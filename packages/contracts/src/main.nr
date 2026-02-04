use aztec::macros::aztec;

pub mod types;
pub mod test;

#[aztec]
pub contract CardEscrow {
    use crate::types::{
        config_note::ConfigNote, escrow_nonce_note::EscrowNonceNote,
        spend_limit_note::SpendLimitNote, spent_amount_epoch_note::SpentAmountEpochNote,
        timelock::Timelock, timelocked_note::TimelockedNote,
    };
    use aztec::{
        macros::{functions::{external, initializer, internal, only_self, view}, storage::storage},
        messages::message_delivery::MessageDelivery,
        oracle::notes::check_nullifier_exists,
        protocol_types::{
            address::AztecAddress,
            constants::GENERATOR_INDEX__INITIALIZATION_NULLIFIER,
            hash::{poseidon2_hash, poseidon2_hash_with_separator},
            storage::map::derive_storage_slot_in_map,
            traits::ToField,
        },
        state_vars::{Map, Owned, PrivateImmutable, PrivateMutable, PublicMutable},
    };
    use std::embedded_curve_ops::EmbeddedCurvePoint;
    use token_contract::Token;

    pub global TIMELOCK_BLOCKS: u32 = 30; // number of blocks that must elapse for a timelock
    pub global EPOCH_LENGTH: u64 = 86400; // seconds in a day
    pub global WITHDRAW_SIG_SEPARATOR: Field = 1;
    pub global SPEND_LIMIT_SIG_SEPARATOR: Field = 2;

    #[storage]
    struct Storage<Context> {
        config: Owned<PrivateImmutable<ConfigNote, Context>, Context>,
        escrow_nonce: Owned<PrivateMutable<EscrowNonceNote, Context>, Context>,
        spend_limit: Owned<PrivateMutable<SpendLimitNote, Context>, Context>,
        timelocks: PublicMutable<Timelock, Context>,
        timelocks_private: Owned<PrivateMutable<TimelockedNote, Context>, Context>,
        spend_epoch: Map<Field, Owned<PrivateMutable<SpentAmountEpochNote, Context>, Context>, Context>,
    }

    ////////////////////////////////
    ////////// CONSTRUCTOR /////////
    ////////////////////////////////

    #[external("private")]
    #[initializer]
    fn constructor(
        token_address: AztecAddress,
        operator_address: AztecAddress,
        operator_pubkey_x: Field,
        operator_pubkey_y: Field,
        spend_limit: u128,
    ) {
        let caller = self.msg_sender().unwrap();

        // Create config note
        let config = ConfigNote {
            token_address,
            user_address: caller,
            operator_address,
            operator_pubkey_x,
            operator_pubkey_y,
        };
        let self_address = self.address;
        self.storage.config.at(self_address).initialize(config).deliver(
            MessageDelivery.CONSTRAINED_ONCHAIN,
        );

        // Initialize empty escrow nonce note
        let escrow_nonce_note = EscrowNonceNote { nonce: 1 };
        self.storage.escrow_nonce.at(self_address).initialize(escrow_nonce_note).deliver(
            MessageDelivery.CONSTRAINED_ONCHAIN,
        );

        // Initialize spend limit note
        let spend_limit_note = SpendLimitNote { amount: spend_limit };
        self.storage.spend_limit.at(self_address).initialize(spend_limit_note).deliver(
            MessageDelivery.CONSTRAINED_ONCHAIN,
        );

        // Initialize empty timelock notes
        let timelocked_note =
            TimelockedNote { proposed_spend_limit: 0, proposed_withdraw_amount: 0 };
        self.storage.timelocks_private.at(self_address).initialize(timelocked_note).deliver(
            MessageDelivery.CONSTRAINED_ONCHAIN,
        );
    }

    /////////////////////////////
    ////////// PRIVATE //////////
    /////////////////////////////

    ////////// DEPOSIT //////////

    /**
     * Privately deposit funds into the card escrow as the user, allowing operator to debit
     * when the card is used offchain.
     *
     * @param amount - the amount of tokens to deposit
     * @param authwit_nonce - the authwit nonce
     */
    #[external("private")]
    fn deposit(amount: u128, authwit_nonce: Field) {
        let self_address = self.address;
        let caller = self.msg_sender().unwrap();

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // transfer tokens in
        self.call(Token::at(config.token_address).transfer_private_to_private(
            caller,
            self_address,
            amount,
            authwit_nonce,
        ));
    }

    ////////// SPEND //////////

    /**
     * Privately "spend" funds as the operator
     * In reality, the operator is debiting from the escrow when the user makes card payments
     * Epoch checks prevent overspending from the card limit in a 24 hour period
     * NOTE: Publicly leaks the fact that a spend happened when the epoch is checked
     *
     * @param amount - the amount of tokens to debit from the escrow
     * @param epoch - the current epoch (day) according to the operator
     */
    #[external("private")]
    fn spend(amount: u128, epoch: Field) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.operator_address == caller, "Unauthorized: not card operator!");

        // get spend limit - for PrivateMutable, get_note() returns NoteMessage
        // which needs to be delivered and the note extracted
        let spend_limit_message = self.storage.spend_limit.at(self_address).get_note();
        let spend_limit_note = spend_limit_message.get_note();
        let current_spend_limit = spend_limit_note.amount;

        // Deliver the note message (required for PrivateMutable read)
        spend_limit_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // store the note using initialize_or_replace with callback
        self
            .storage
            .spend_epoch
            .at(epoch)
            .at(self_address)
            .initialize_or_replace(|opt_note: Option<SpentAmountEpochNote>| {
                let mut new_spent = amount;
                if opt_note.is_some() {
                    new_spent += opt_note.unwrap().spent_amount;
                }
                // check the spend amount against the limit
                assert(current_spend_limit >= new_spent, "Spend limit exceeded!");
                SpentAmountEpochNote { spent_amount: new_spent }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // transfer the tokens out
        self.call(Token::at(config.token_address).transfer_private_to_private(
            self_address,
            caller,
            amount,
            0,
        ));
        // enqueue a check to make sure the asserted epoch is correct
        self.enqueue(CardEscrow::at(self_address).check_epoch(epoch));

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    ////////// WITHDRAW //////////

    /**
     * Privately withdraw funds from the escrow with the consent of the operator
     * 
     * @param amount - the amount of tokens to withdraw
     * @param signature - the operator's signature authorizing the withdrawal
     */
    #[external("private")]
    fn withdraw(amount: u128, signature: [u8; 64]) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // get the escrow nonce for signature verification
        // get_note() returns NoteMessage, we extract the note and deliver it
        let nonce_message = self.storage.escrow_nonce.at(self_address).get_note();
        let current_nonce = nonce_message.get_note().nonce;
        nonce_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // authenticate the signature using the current nonce
        let preimage =
            [self.address.to_field(), amount as Field, current_nonce, WITHDRAW_SIG_SEPARATOR];
        let payload: [u8; 32] = poseidon2_hash(preimage).to_le_bytes();
        let pub_key = EmbeddedCurvePoint {
            x: config.operator_pubkey_x,
            y: config.operator_pubkey_y,
            is_infinite: false,
        };
        schnorr::verify_signature(pub_key, signature, payload);

        // check no pending spend limit change or withdrawal
        // get_note() returns NoteMessage, we extract the note and deliver it
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let has_pending_timelock = (timelocked_note.proposed_spend_limit != 0)
            | (timelocked_note.proposed_withdraw_amount != 0);
        timelocked_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);
        assert(
            !has_pending_timelock,
            "Cannot change spend limit by signature while any timelock is active!",
        );

        // transfer tokens out unilaterally
        self.call(Token::at(config.token_address).transfer_private_to_private(
            self_address,
            caller,
            amount,
            0,
        ));

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    /**
     * Privately prepare a forced withdrawal of funds from the escrow as the user
     * Will be subject to a timelock to prevent malicious double-spends with card
     * NOTE: Publicly leaks the fact that a withdrawal is prepared by setting the timelock
     *
     * @param amount - the maximum amount of tokens to withdraw
     */
    #[external("private")]
    fn prepare_forced_withdrawal(amount: u128) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // update the timelock in mutable config using replace with callback
        self
            .storage
            .timelocks_private
            .at(self_address)
            .replace(|note: TimelockedNote| {
                TimelockedNote {
                    proposed_spend_limit: note.proposed_spend_limit,
                    proposed_withdraw_amount: amount,
                }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // publicly enqueue the timelock
        self.enqueue(CardEscrow::at(self_address)._set_timelock(false, true));

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    /**
     * Privately finalize a forced withdrawal of funds from the escrow as the user
     * If a spend has happened that exceeds the maximum withdrawable amount, the user
     * can withdraw the difference
     * NOTE: Publicly leaks the fact that a withdrawal is finalized by clearing the timelock
     *
     * @param amount - the amount of tokens to withdraw (must be <= proposed withdraw amount)
     */
    #[external("private")]
    fn finalize_forced_withdrawal(amount: u128) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // get the timelocked note to read the proposed withdraw amount
        // get_note() returns NoteMessage, we extract the note and deliver it
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let proposed_withdraw_amount = timelocked_note.proposed_withdraw_amount;
        let proposed_spend_limit = timelocked_note.proposed_spend_limit;
        timelocked_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // check there is a pending withdrawal
        assert(proposed_withdraw_amount != 0, "No withdrawal has been scheduled!");

        // determine amount to withdraw
        let amount_to_withdraw = if amount > 0 {
            assert(
                amount <= proposed_withdraw_amount,
                "Requested withdraw amount exceeds proposed withdraw amount!",
            );
            amount
        } else {
            proposed_withdraw_amount
        };

        // reset the timelock note
        self
            .storage
            .timelocks_private
            .at(self_address)
            .replace(|_note: TimelockedNote| {
                TimelockedNote {
                    proposed_spend_limit: proposed_spend_limit,
                    proposed_withdraw_amount: 0,
                }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // transfer the tokens out
        self.call(Token::at(config.token_address).transfer_private_to_private(
            self_address,
            caller,
            amount_to_withdraw,
            0,
        ));

        // enqueue public check that timelock is elapsed
        self.enqueue(CardEscrow::at(self_address)._elapse_timelock(false, true));

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    ////////// SPEND LIMIT //////////

    /**
     * Privately change the spend limit with the consent of the operator
     *
     * @param new_spend_limit - the new spend limit to set
     * @param signature - the operator's signature authorizing the spend limit change
     */
    #[external("private")]
    fn change_spend_limit(new_spend_limit: u128, signature: [u8; 64]) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card operator!");

        // get the escrow nonce for signature verification
        // get_note() returns NoteMessage, we extract the note and deliver it
        let nonce_message = self.storage.escrow_nonce.at(self_address).get_note();
        let current_nonce = nonce_message.get_note().nonce;
        nonce_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // authenticate the signature using the current nonce
        let preimage = [
            self.address.to_field(),
            new_spend_limit as Field,
            current_nonce,
            SPEND_LIMIT_SIG_SEPARATOR,
        ];
        let payload: [u8; 32] = poseidon2_hash(preimage).to_le_bytes();
        let pub_key = EmbeddedCurvePoint {
            x: config.operator_pubkey_x,
            y: config.operator_pubkey_y,
            is_infinite: false,
        };
        schnorr::verify_signature(pub_key, signature, payload);

        // check no pending spend limit change or withdrawal
        // get_note() returns NoteMessage, we extract the note and deliver it
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let has_pending_timelock = (timelocked_note.proposed_spend_limit != 0)
            | (timelocked_note.proposed_withdraw_amount != 0);
        timelocked_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);
        assert(
            !has_pending_timelock,
            "Cannot change spend limit by signature while any timelock is active!",
        );

        // update the spend limit unilaterally
        self
            .storage
            .spend_limit
            .at(self_address)
            .replace(|_note: SpendLimitNote| SpendLimitNote { amount: new_spend_limit })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    /**
     * Privately prepare a forced change of the spend limit as the user
     * Will be subject to a timelock to prevent malicious double-spends with card
     * NOTE: Publicly leaks the fact that a spend limit change is happening by setting the timelock
     *
     * @param new_spend_limit - the new spend limit to set
     */
    #[external("private")]
    fn prepare_forced_spend_limit_change(new_spend_limit: u128) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // update the timelocked note using replace with callback
        self
            .storage
            .timelocks_private
            .at(self_address)
            .replace(|note: TimelockedNote| {
                TimelockedNote {
                    proposed_spend_limit: new_spend_limit,
                    proposed_withdraw_amount: note.proposed_withdraw_amount,
                }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // publicly enqueue the timelock
        self.enqueue(CardEscrow::at(self_address)._set_timelock(true, false));
    }

    /**
     * Privately finalize a forced change of the spend limit as the user
     * NOTE: Publicly leaks the fact that a spend limit change is happening by clearing the
     */
    #[external("private")]
    fn finalize_forced_spend_limit_change() {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(
            (config.user_address == caller) | (config.operator_address == caller),
            "Unauthorized: not card user or operator!",
        );

        // check that a spend limit change has been scheduled
        // get_note() returns NoteMessage, we extract the note and deliver it
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let proposed_spend_limit = timelocked_note.proposed_spend_limit;
        let proposed_withdraw_amount = timelocked_note.proposed_withdraw_amount;
        timelocked_message.deliver(MessageDelivery.CONSTRAINED_ONCHAIN);
        assert(proposed_spend_limit != 0, "No spend limit change has been scheduled!");

        // reset the timelock note
        self
            .storage
            .timelocks_private
            .at(self_address)
            .replace(|_note: TimelockedNote| {
                TimelockedNote {
                    proposed_spend_limit: 0,
                    proposed_withdraw_amount: proposed_withdraw_amount,
                }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // update the spend limit
        self
            .storage
            .spend_limit
            .at(self_address)
            .replace(|_note: SpendLimitNote| SpendLimitNote { amount: proposed_spend_limit })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // enqueue public check that timelock is elapsed
        self.enqueue(CardEscrow::at(self_address)._elapse_timelock(true, false));
    }

    ////////// TIMELOCKS //////////

    /**
     * Cancel any pending timelocks as the user
     * NOTE: Publicly leaks the fact that either timelock is being cancelled by clearing the timelocks
     *
     * @param cancel_spend_limit - whether to cancel a pending spend limit change
     * @param cancel_withdraw - whether to cancel a pending withdrawal
     */
    #[external("private")]
    fn cancel_timelocks(spend_limit: bool, withdraw: bool) {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;

        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // reset the timelock note using replace with callback
        self
            .storage
            .timelocks_private
            .at(self_address)
            .replace(|note: TimelockedNote| {
                TimelockedNote {
                    proposed_spend_limit: if spend_limit {
                        0
                    } else {
                        note.proposed_spend_limit
                    },
                    proposed_withdraw_amount: if withdraw {
                        0
                    } else {
                        note.proposed_withdraw_amount
                    },
                }
            })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);

        // reset the public timelock
        self.enqueue(CardEscrow::at(self_address)._cancel_timelock(spend_limit, withdraw));

        // bump nonce to invalidate any pending signatures
        self.internal._bump_nonce();
    }

    ////////// NONCE //////////

    /**
     * Privately bump the escrow nonce
     * Emergency function that allows the operator to invalidate a signature they provided
     */
    #[external("private")]
    fn bump_nonce() {
        let caller = self.msg_sender().unwrap();
        let self_address = self.address;
        // authorize this call - use get_note for PrivateImmutable (read-only)
        let config = self.storage.config.at(self_address).get_note();
        assert(config.operator_address == caller, "Unauthorized: not card user!");

        // bump the nonce
        self.internal._bump_nonce();
    }

    ////////////////////////////
    ////////// PUBLIC //////////
    ////////////////////////////

    /**
     * Public function to set a timelock to the current block
     * NOTE: internal - only called by "prepare" functions!
     *
     * @param spend_limit - whether to set the spend limit timelock
     * @param withdraw - whether to set the withdraw timelock
     */
    #[external("public")]
    #[only_self]
    fn _set_timelock(spend_limit: bool, withdraw: bool) {
        let mut timelock = self.storage.timelocks.read();
        let current_block = self.context.block_number();
        if spend_limit {
            assert(timelock.spend_limit_timelock == 0, "Spend limit timelock already exists!");
            timelock.spend_limit_timelock = current_block;
        }
        if withdraw {
            assert(timelock.withdraw_timelock == 0, "Withdraw timelock already exists!");
            timelock.withdraw_timelock = current_block;
        }
        self.storage.timelocks.write(timelock);
    }

    /**
     * Public function that checks that a timelock has elapsed and clears it
     * NOTE: internal - only called by "finalize" functions!
     *
     * @param spend_limit - whether to check the spend limit timelock
     * @param withdraw - whether to check the withdraw timelock
     */
    #[external("public")]
    #[only_self]
    fn _elapse_timelock(spend_limit: bool, withdraw: bool) {
        let mut timelock = self.storage.timelocks.read();
        let current_block = self.context.block_number();
        if spend_limit {
            assert(
                timelock.spend_limit_timelock + TIMELOCK_BLOCKS <= current_block,
                "Spend limit timelock not elapsed!",
            );
            timelock.withdraw_timelock = 0;
        }
        if withdraw {
            assert(
                timelock.withdraw_timelock + TIMELOCK_BLOCKS <= current_block,
                "Withdraw timelock not elapsed!",
            );
            timelock.withdraw_timelock = 0;
        }
        self.storage.timelocks.write(timelock);
    }

    /**
     * Public function to cancel a timelock
     * NOTE: internal - only called by "cancel_timelocks"!
     *
     * @param spend_limit - whether to cancel the spend limit timelock
     * @param withdraw - whether to cancel the withdraw timelock
     */
    #[external("public")]
    #[only_self]
    fn _cancel_timelock(spend_limit: bool, withdraw: bool) {
        let mut timelock = self.storage.timelocks.read();
        if spend_limit {
            timelock.spend_limit_timelock = 0;
        }
        if withdraw {
            timelock.withdraw_timelock = 0;
        }
        self.storage.timelocks.write(timelock);
    }

    /**
     * Public function to check that an epoch asserted privately matches the public state
     * NOTE: internal - only called by "spend"!
     *
     * @param asserted_epoch - the epoch to check
     */
    #[external("public")]
    #[only_self]
    fn check_epoch(asserted_epoch: Field) {
        let timestamp = self.context.timestamp();
        let current_epoch = (timestamp / EPOCH_LENGTH) as Field;
        assert(current_epoch == asserted_epoch, "Epoch mismatch!");
    }

    /** 
     * Public view function to get the current timelocks
     * @return - the blocks each timelock was set at (0 if not set)
     */
    #[external("public")]
    #[view]
    fn get_timelocks_public() -> Timelock {
        self.storage.timelocks.read()
    }

    ////////////////////////////
    ///////// INTERNAL /////////
    ////////////////////////////

    /**
     * Internal function to handle bumping the escrow nonce
     * NOTE: used every time an action that could jeopardize a signature is taken
     */
    #[internal("private")]
    fn _bump_nonce() {
        let self_address = self.address;
        self
            .storage
            .escrow_nonce
            .at(self_address)
            .replace(|note: EscrowNonceNote| EscrowNonceNote { nonce: note.nonce + 1 })
            .deliver(MessageDelivery.CONSTRAINED_ONCHAIN);
    }

    /**
     * Unconstrained utility to check if a spend epoch note has been initialized
     * Without checking for initialization, we cannot determine whether to create a
     * new note or update an existing one. This utility prevents needing two different
     * functions depending on whether it is the first spend of the epoch
     *
     * NOTE: Even though it is unconstrained, it is safe to use without extra checks
     *       since if the bool is wrong it will fail constraints in either case - can't
     *       initalize if already initialized, can't replace if not initalized
     * @param epoch - the epoch to check
     * @return - whether the epoch note has been initialized
     */
    #[external("utility")]
    unconstrained fn check_spend_epoch_initialized(epoch: Field) -> pub bool {
        // get the slot the spent amount epoch note would be stored at
        let map_slot = CardEscrow::storage_layout().spend_epoch.slot;
        let epoch_slot = derive_storage_slot_in_map(map_slot, epoch);
        // compute the initialization nullifier
        let nullifier =
            poseidon2_hash_with_separator([epoch_slot], GENERATOR_INDEX__INITIALIZATION_NULLIFIER);
        // check with oracle call if it exists and return
        check_nullifier_exists(nullifier)
    }

    ////////////////////////////
    ///////// UTILITY //////////
    ////////////////////////////

    /** Get the current nonce of the card escrow for signing purposes */
    #[external("utility")]
    unconstrained fn get_nonce() -> pub Field {
        let self_address = self.address;
        self.storage.escrow_nonce.at(self_address).view_note().nonce
    }

    /** Get the static config of the card escrow */
    #[external("utility")]
    unconstrained fn get_config() -> pub ConfigNote {
        let self_address = self.address;
        self.storage.config.at(self_address).view_note()
    }

    /** Get the current spend limit of the card escrow */
    #[external("utility")]
    unconstrained fn get_spend_limit() -> pub u128 {
        let self_address = self.address;
        let spend_limit_note = self.storage.spend_limit.at(self_address).view_note();
        spend_limit_note.amount
    }

    /** Get the currently set proposed values being timelocked */
    #[external("utility")]
    unconstrained fn get_timelocks_private() -> pub TimelockedNote {
        let self_address = self.address;
        self.storage.timelocks_private.at(self_address).view_note()
    }
}
