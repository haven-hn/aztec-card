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
        protocol::{address::AztecAddress, hash::poseidon2_hash, traits::ToField},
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

    /// Constructor accepts user_address explicitly (instead of msg_sender) so that the TXE
    /// can deploy with from=contract_address for scope expansion, while still recording the
    /// correct user. In production, the deployer passes their own address.
    #[external("private")]
    #[initializer]
    fn constructor(
        token_address: AztecAddress,
        user_address: AztecAddress,
        operator_address: AztecAddress,
        operator_pubkey_x: Field,
        operator_pubkey_y: Field,
        spend_limit: u128,
    ) {
        let self_address = self.address;

        let config = ConfigNote {
            token_address,
            user_address,
            operator_address,
            operator_pubkey_x,
            operator_pubkey_y,
        };
        self.storage.config.at(self_address).initialize(config).deliver(
            MessageDelivery.ONCHAIN_CONSTRAINED,
        );

        let escrow_nonce_note = EscrowNonceNote { nonce: 1 };
        self.storage.escrow_nonce.at(self_address).initialize(escrow_nonce_note).deliver(
            MessageDelivery.ONCHAIN_CONSTRAINED,
        );

        let spend_limit_note = SpendLimitNote { amount: spend_limit };
        self.storage.spend_limit.at(self_address).initialize(spend_limit_note).deliver(
            MessageDelivery.ONCHAIN_CONSTRAINED,
        );

        let timelocked_note =
            TimelockedNote { proposed_spend_limit: 0, proposed_withdraw_amount: 0 };
        self.storage.timelocks_private.at(self_address).initialize(timelocked_note).deliver(
            MessageDelivery.ONCHAIN_CONSTRAINED,
        );
    }

    /////////////////////////////
    ////////// PRIVATE //////////
    /////////////////////////////
    //
    // All outer functions are thin wrappers that only capture msg_sender() and delegate
    // via self.call() to an inner #[only_self] function. This is required because:
    //
    // 1. The contract uses Owned<PrivateMutable> state vars owned by the contract address
    // 2. These state vars need the contract's own keys for read/write operations
    // 3. In v4, key access is gated by "scopes" - only addresses in the execution scope
    //    can have their keys accessed
    // 4. The initial scope is [from] (the caller), which does NOT include the contract
    // 5. self.call() creates a nested oracle call that triggers scope expansion:
    //    the target contract address is added to the scopes
    // 6. Inside the inner function, scope = [from, contract_address], enabling key access
    //
    // IMPORTANT: No state reads (not even PrivateImmutable) should happen in outer functions
    // because notes created during deployment are stored with scope=contract_address, and
    // the outer function's scope [from] doesn't include contract_address.

    ////////// DEPOSIT //////////

    #[external("private")]
    fn deposit(amount: u128, authwit_nonce: Field) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._deposit(caller, amount, authwit_nonce));
    }

    ////////// SPEND //////////

    #[external("private")]
    fn spend(amount: u128, epoch: Field) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._spend(caller, amount, epoch));
    }

    ////////// WITHDRAW //////////

    #[external("private")]
    fn withdraw(amount: u128, signature: [u8; 64]) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._withdraw(caller, amount, signature));
    }

    #[external("private")]
    fn prepare_forced_withdrawal(amount: u128) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._prepare_forced_withdrawal(caller, amount));
    }

    #[external("private")]
    fn finalize_forced_withdrawal(amount: u128) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._finalize_forced_withdrawal(caller, amount));
    }

    ////////// SPEND LIMIT //////////

    #[external("private")]
    fn change_spend_limit(new_spend_limit: u128, signature: [u8; 64]) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._change_spend_limit(
            caller,
            new_spend_limit,
            signature,
        ));
    }

    #[external("private")]
    fn prepare_forced_spend_limit_change(new_spend_limit: u128) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._prepare_forced_spend_limit_change(
            caller,
            new_spend_limit,
        ));
    }

    #[external("private")]
    fn finalize_forced_spend_limit_change() {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._finalize_forced_spend_limit_change(caller));
    }

    ////////// TIMELOCKS //////////

    #[external("private")]
    fn cancel_timelocks(spend_limit: bool, withdraw: bool) {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._cancel_timelocks(
            caller,
            spend_limit,
            withdraw,
        ));
    }

    ////////// NONCE //////////

    #[external("private")]
    fn bump_nonce() {
        let caller = self.msg_sender();
        let self_address = self.address;
        self.call(CardEscrow::at(self_address)._bump_nonce_external(caller));
    }

    ////////////////////////////
    ////////// PUBLIC //////////
    ////////////////////////////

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

    #[external("public")]
    #[only_self]
    fn check_epoch(asserted_epoch: Field) {
        let timestamp = self.context.timestamp();
        let current_epoch = (timestamp / EPOCH_LENGTH) as Field;
        assert(current_epoch == asserted_epoch, "Epoch mismatch!");
    }

    #[external("public")]
    #[view]
    fn get_timelocks_public() -> Timelock {
        self.storage.timelocks.read()
    }

    //////////////////////////////////////////////////////////
    ////////// PRIVATE #[only_self] (scope expansion) ////////
    //////////////////////////////////////////////////////////
    //
    // These functions are called via self.call(CardEscrow::at(self.address).xxx(...))
    // which generates a real nested oracle call. The nested call triggers scope expansion
    // in the PrivateExecutionOracle, adding the contract address to the execution scope.
    // This allows the contract to access its own keys and notes.

    #[external("private")]
    #[only_self]
    fn _deposit(caller: AztecAddress, amount: u128, authwit_nonce: Field) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        self.call(Token::at(config.token_address).transfer_private_to_private(
            caller,
            self_address,
            amount,
            authwit_nonce,
        ));
    }

    #[external("private")]
    #[only_self]
    fn _spend(caller: AztecAddress, amount: u128, epoch: Field) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.operator_address == caller, "Unauthorized: not card operator!");

        // get spend limit
        let spend_limit_message = self.storage.spend_limit.at(self_address).get_note();
        let spend_limit_note = spend_limit_message.get_note();
        let current_spend_limit = spend_limit_note.amount;
        spend_limit_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
                assert(current_spend_limit >= new_spent, "Spend limit exceeded!");
                SpentAmountEpochNote { spent_amount: new_spent }
            })
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    #[external("private")]
    #[only_self]
    fn _withdraw(caller: AztecAddress, amount: u128, signature: [u8; 64]) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // get the escrow nonce for signature verification
        let nonce_message = self.storage.escrow_nonce.at(self_address).get_note();
        let current_nonce = nonce_message.get_note().nonce;
        nonce_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let has_pending_timelock = (timelocked_note.proposed_spend_limit != 0)
            | (timelocked_note.proposed_withdraw_amount != 0);
        timelocked_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);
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
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    #[external("private")]
    #[only_self]
    fn _prepare_forced_withdrawal(caller: AztecAddress, amount: u128) {
        let self_address = self.address;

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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // publicly enqueue the timelock
        self.enqueue(CardEscrow::at(self_address)._set_timelock(false, true));

        // bump nonce to invalidate any pending signatures
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    #[external("private")]
    #[only_self]
    fn _finalize_forced_withdrawal(caller: AztecAddress, amount: u128) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // get the timelocked note to read the proposed withdraw amount
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let proposed_withdraw_amount = timelocked_note.proposed_withdraw_amount;
        let proposed_spend_limit = timelocked_note.proposed_spend_limit;
        timelocked_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    #[external("private")]
    #[only_self]
    fn _change_spend_limit(
        caller: AztecAddress,
        new_spend_limit: u128,
        signature: [u8; 64],
    ) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.user_address == caller, "Unauthorized: not card user!");

        // get the escrow nonce for signature verification
        let nonce_message = self.storage.escrow_nonce.at(self_address).get_note();
        let current_nonce = nonce_message.get_note().nonce;
        nonce_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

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
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let has_pending_timelock = (timelocked_note.proposed_spend_limit != 0)
            | (timelocked_note.proposed_withdraw_amount != 0);
        timelocked_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);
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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // bump nonce to invalidate any pending signatures
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    #[external("private")]
    #[only_self]
    fn _prepare_forced_spend_limit_change(caller: AztecAddress, new_spend_limit: u128) {
        let self_address = self.address;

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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // publicly enqueue the timelock
        self.enqueue(CardEscrow::at(self_address)._set_timelock(true, false));
    }

    #[external("private")]
    #[only_self]
    fn _finalize_forced_spend_limit_change(caller: AztecAddress) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(
            (config.user_address == caller) | (config.operator_address == caller),
            "Unauthorized: not card user or operator!",
        );

        // check that a spend limit change has been scheduled
        let timelocked_message = self.storage.timelocks_private.at(self_address).get_note();
        let timelocked_note = timelocked_message.get_note();
        let proposed_spend_limit = timelocked_note.proposed_spend_limit;
        let proposed_withdraw_amount = timelocked_note.proposed_withdraw_amount;
        timelocked_message.deliver(MessageDelivery.ONCHAIN_CONSTRAINED);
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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // update the spend limit
        self
            .storage
            .spend_limit
            .at(self_address)
            .replace(|_note: SpendLimitNote| SpendLimitNote { amount: proposed_spend_limit })
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // enqueue public check that timelock is elapsed
        self.enqueue(CardEscrow::at(self_address)._elapse_timelock(true, false));
    }

    #[external("private")]
    #[only_self]
    fn _cancel_timelocks(caller: AztecAddress, spend_limit: bool, withdraw: bool) {
        let self_address = self.address;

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
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);

        // reset the public timelock
        self.enqueue(CardEscrow::at(self_address)._cancel_timelock(spend_limit, withdraw));

        // bump nonce to invalidate any pending signatures
        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    /// External bump_nonce with auth check (called from outer bump_nonce wrapper)
    #[external("private")]
    #[only_self]
    fn _bump_nonce_external(caller: AztecAddress) {
        let self_address = self.address;

        let config = self.storage.config.at(self_address).get_note();
        assert(config.operator_address == caller, "Unauthorized: not card operator!");

        self.call(CardEscrow::at(self_address)._bump_nonce());
    }

    /// Internal bump nonce (called from other #[only_self] functions, no auth check)
    #[external("private")]
    #[only_self]
    fn _bump_nonce() {
        let self_address = self.address;
        self
            .storage
            .escrow_nonce
            .at(self_address)
            .replace(|note: EscrowNonceNote| EscrowNonceNote { nonce: note.nonce + 1 })
            .deliver(MessageDelivery.ONCHAIN_CONSTRAINED);
    }

    ////////////////////////////
    ///////// UTILITY //////////
    ////////////////////////////

    #[external("utility")]
    unconstrained fn check_spend_epoch_initialized(epoch: Field) -> pub bool {
        let self_address = self.address;
        self.storage.spend_epoch.at(epoch).at(self_address).is_initialized()
    }

    #[external("utility")]
    unconstrained fn get_nonce() -> pub Field {
        let self_address = self.address;
        self.storage.escrow_nonce.at(self_address).view_note().nonce
    }

    #[external("utility")]
    unconstrained fn get_config() -> pub ConfigNote {
        let self_address = self.address;
        self.storage.config.at(self_address).view_note()
    }

    #[external("utility")]
    unconstrained fn get_spend_limit() -> pub u128 {
        let self_address = self.address;
        let spend_limit_note = self.storage.spend_limit.at(self_address).view_note();
        spend_limit_note.amount
    }

    #[external("utility")]
    unconstrained fn get_timelocks_private() -> pub TimelockedNote {
        let self_address = self.address;
        self.storage.timelocks_private.at(self_address).view_note()
    }
}
