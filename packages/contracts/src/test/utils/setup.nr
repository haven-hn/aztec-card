use crate::{
    CardEscrow,
    test::utils::token::mint_to_private,
};
use token_contract::Token;
use dep::aztec::{
    context::PrivateCall,
    protocol::address::AztecAddress,
    oracle::random::random,
    test::helpers::{
        test_environment::TestEnvironment,
        txe_oracles,
    },
};
// Token metadata
pub global USDC_NAME: str<31> = "USD Coin\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n";
pub global USDC_SYMBOL: str<31> = "USDC\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n";
pub global USDC_DECIMALS: u8 = 6;

pub global USDC_MINT_AMOUNT: u128 = (10000 * 10.pow_32(6)) as u128;
pub global INITIAL_SPEND_LIMIT: u128 = (1000 * 10.pow_32(6)) as u128;

// Named structs for easy readability
pub struct TestAccounts {
    pub minter: AztecAddress,
    pub user: AztecAddress,
    pub operator: AztecAddress,
    pub external: AztecAddress,
    pub escrow_secret: Field
}

pub struct TestContracts {
    pub usdc: AztecAddress,
    pub card_escrow: AztecAddress,
}

/**
 * Setup hook for test environment
 *
 * @param mint - if true, mint USDC to seller and ETH to buyer
 * @return
 *          - the TXE test environment context
 *          - named accounts deployed for the test
 *          - named contracts deployed for the test
 */
pub unconstrained fn setup(mint: bool) -> (
    TestEnvironment,
    TestAccounts,
    TestContracts,
) {
    // setup accounts
    let mut env = TestEnvironment::new();
    let accounts = setup_accounts::<4>(&mut env);
    let mut test_accounts = TestAccounts {
        minter: accounts[0],
        user: accounts[1],
        operator: accounts[2],
        external: accounts[3],
        escrow_secret: 0
    };
    // deploy contracts
    let usdc = deploy_token_contract(
        &mut env,
        test_accounts.minter,
        USDC_NAME,
        USDC_SYMBOL,
        USDC_DECIMALS
    );
    let (card_escrow, escrow_secret) = deploy_card_escrow_contract(
        &mut env,
        test_accounts.user,
        usdc,
        test_accounts.operator,
        INITIAL_SPEND_LIMIT
    );
    // mint to accounts
    if (mint) {
        mint_to_private(
            env,
            usdc,
            test_accounts.minter,
            test_accounts.user,
            USDC_MINT_AMOUNT
        );
    }
    // named contract struct
    let test_contracts = TestContracts { usdc, card_escrow };
    test_accounts.escrow_secret = escrow_secret;

    (env, test_accounts, test_contracts)
}

/**
 * Sets up account contracts in the TXE and returns their addresses for use in tests
 *
 * @param NUM_ACCOUNTS - number of accounts to setup
 * @param env - the TXE test environment context
 * @return array of account addresses
 */
pub unconstrained fn setup_accounts<let NUM_ACCOUNTS: u32>(
    env: &mut TestEnvironment
) -> [AztecAddress; NUM_ACCOUNTS] {
    // Setup env, generate keys
    let mut accounts = [AztecAddress::zero(); NUM_ACCOUNTS];
    for i in 0..NUM_ACCOUNTS {
        accounts[i] = env.create_contract_account();
    }
    accounts
}

/**
 * Deploys a token contract with the minter constructor in the TXE and returns its address
 *
 * @param env - the TXE test environment context
 * @param owner - the deployer & minter of the token contract
 * @param name - the name of the token
 * @param symbol - the symbol of the token
 * @param decimals - the number of decimals for the token
 * @return the address of the deployed token contract
 */
pub unconstrained fn deploy_token_contract(
    env: &mut TestEnvironment,
    owner: AztecAddress,
    name: str<31>,
    symbol: str<31>,
    decimals: u8
) -> AztecAddress {
    let initializer_call_interface = Token::interface()
        .constructor_with_minter(
            name,
            symbol,
            decimals,
            owner,
            AztecAddress::zero(),
        );
    let contract_address = env
        .deploy("../../deps/aztec-standards/@token_contract/Token")
        .with_public_initializer(owner, initializer_call_interface);

    contract_address
}

/**
 * Deploys a card escrow contract in the TXE and returns its address and secret
 * NOTE: operator schnorr key is 0'd since we cannot generate signatures in TXE
 *       and thus never test this functionality in the TXE!
 *
 * @param env - the TXE test environment context
 * @param user - the user who deposits funds and holds the spending card (and deployer)
 * @param token - the address of the token to be held in escrow
 * @param operator - the operator of the card who debits when the user spends from the card
 * @return
 *        - the address of the deployed card escrow contract
 *        - the escrow secret
 */
pub unconstrained fn deploy_card_escrow_contract(
    env: &mut TestEnvironment,
    user: AztecAddress,
    token: AztecAddress,
    operator: AztecAddress,
    spend_limit: u128
) -> (AztecAddress, Field) {
    // Safety: random() is used for testing only to generate escrow secret
    let escrow_secret = random();

    // Build the initializer call to extract name, selector, and args
    let initializer_call = CardEscrow::interface()
        .constructor(
            token,
            user,      // user_address: passed explicitly for scope-expansion deploy
            operator,
            0, // fake pubkeys since this cant be tested in txe
            0, // fake pubkeys since this cant be tested in txe
            spend_limit
        );

    let name = initializer_call.name;
    let selector = initializer_call.selector;
    let args = initializer_call.args;

    // Deploy manually: register the contract with a non-zero secret for key registration
    // Safety: random() is used as deploy secret for TXE key registration
    let deploy_secret = random();
    let instance = txe_oracles::deploy("CardEscrow", name, args, deploy_secret);
    let contract_address = instance.to_address();

    // Call the initializer with from=contract_address (instead of from=user).
    // This sets the execution scope to [contract_address], giving the constructor
    // access to the contract's own keys for Owned<PrivateMutable> initialization.
    let _ = env.call_private(
        contract_address,
        PrivateCall::<_, _, ()>::new(contract_address, selector, name, args)
    );

    (contract_address, escrow_secret)
}
