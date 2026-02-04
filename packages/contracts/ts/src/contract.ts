import { AztecAddress } from "@aztec/aztec.js/addresses";
import { PXE } from "@aztec/pxe/client/bundle";
import { Fr } from "@aztec/aztec.js/fields";
import { Contract, DeployMethod } from "@aztec/aztec.js/contracts";
import type { Wallet } from "@aztec/aztec.js/wallet";
import type { DeployOptions, SendInteractionOptions, WaitOpts } from "@aztec/aztec.js/contracts";
import { deriveKeys } from "@aztec/stdlib/keys";
import { computeContractAddressFromInstance, computePartialAddress, ContractInstanceWithAddress, getContractClassFromArtifact } from "@aztec/stdlib/contract";
import {
    CardEscrowContract,
    CardEscrowContractArtifact,
    TokenContract,
    TokenContractArtifact
} from "./artifacts";
import {TxHash} from "@aztec/stdlib/tx";
import {createAztecNodeClient} from "@aztec/stdlib/interfaces/client";

/**
 * Deploys a new instance of the Aztec Card Escrow Contract
 * @dev ensures contract is built with known encryption keys and adds to deployer PXE
 *
 * @param pxe - the PXE of the deploying account
 * @param deployer - the account deploying the Aztec Card Escrow Contract
 * @param tokenAddress - the address of the token debited by the card operator
 * @param operatorAddress - address of the account allowed to debit the card
 * @param spendLimit - the initial maximum amount that can be spent by the operator
 * @param opts - Aztec function send and wait options (optional)
 * @returns
 *          contract - the deployed Aztec Card Escrow Contract
 *          secretKey - the master key for the contract
 */
export async function deployEscrowContract(
    pxe: PXE,
    deployer: Wallet,
    tokenAddress: AztecAddress,
    operatorAddress: AztecAddress,
    operatorSchnorrPubkey: { x: bigint, y: bigint },
    spendLimit: bigint,
    opts: { deploy: DeployOptions, wait?: WaitOpts }
): Promise<{ contract: CardEscrowContract, secretKey: Fr, partialAddress: Fr }> {
    // get keys for contract
    const contractSecretKey = Fr.random();
    const contractPublicKeys = (await deriveKeys(contractSecretKey)).publicKeys;

    // set up contract deployment tx
    const contractDeployment = await Contract.deployWithPublicKeys(
        contractPublicKeys,
        deployer,
        CardEscrowContractArtifact,
        [
            tokenAddress,
            operatorAddress,
            operatorSchnorrPubkey.x,
            operatorSchnorrPubkey.y,
            spendLimit
        ],
    );

    // add contract decryption keys to PXE
    const partialAddress = await computePartialAddress(
        await contractDeployment.getInstance(),
    );
    await pxe.registerAccount(contractSecretKey, partialAddress);
    // deploy contract
    const contract = await contractDeployment
        .send(opts.deploy)
        .deployed(opts.wait);
    return {
        contract: contract as CardEscrowContract,
        secretKey: contractSecretKey,
        partialAddress,
    };
}

/**
 * Deploys a new instance of Defi-Wonderland's Fungible Token Contract
 * @param tokenMetadata - the name, symbol, and decimals of the token
 * @param deployer - the wallet deploying the token contract
 * @param deployerAddress - the address of the deployer (V3: Wallet doesn't have getAddress())
 * @param opts - Aztec function send and wait options (optional)
 * @returns - the deployed Token Contract
 */
export async function deployTokenContractWithMinter(
    tokenMetadata: { name: string; symbol: string; decimals: number },
    deployer: Wallet,
    deployerAddress: AztecAddress,
    opts: { deploy: DeployOptions, wait?: WaitOpts }
): Promise<TokenContract> {
    const contract = await Contract.deploy(
        deployer,
        TokenContractArtifact,
        [
            tokenMetadata.name,
            tokenMetadata.symbol,
            tokenMetadata.decimals,
            deployerAddress, // V3: use explicit address parameter
            AztecAddress.ZERO,
        ],
        "constructor_with_minter",
    )
        .send(opts.deploy)
        .deployed(opts.wait);
    return contract as TokenContract;
}

/**
 * Deposits tokens into the escrow contract
 * @param escrow - the escrow contract
 * @param caller - the wallet calling the deposit
 * @param callerAddress - the address of the caller (V3: Wallet doesn't have getAddress())
 * @param token - the token contract
 * @param amount - the amount to deposit
 * @param opts - send and wait options
 * @returns the transaction hash
 */
export async function depositToEscrow(
    escrow: CardEscrowContract,
    caller: Wallet,
    callerAddress: AztecAddress,
    token: TokenContract,
    amount: bigint,
    opts: { send: SendInteractionOptions, wait?: WaitOpts }
): Promise<TxHash> {
    escrow = escrow.withWallet(caller);
    // create authwit
    const nonce = Fr.random();
    // V3 Migration: createAuthWit now takes CallIntent with { caller, call: FunctionCall }
    // Use getFunctionCall() to convert ContractFunctionInteraction to FunctionCall
    const transferCall = await token.methods.transfer_private_to_private(
        callerAddress,
        escrow.address,
        amount,
        nonce,
    ).getFunctionCall();
    const authwit = await caller.createAuthWit(callerAddress, {
        caller: escrow.address,
        call: transferCall,
    });
    // send transfer_in with authwit
    const receipt = await escrow
        .methods
        .deposit(amount, nonce)
        .with({ authWitnesses: [authwit], })
        .send(opts.send)
        .wait(opts.wait);
    // return tx hash
    return receipt.txHash;
}


/**
 * Checks that a private balance of a token for a specific address matches expectations
 * @param token - the token balance to query
 * @param address - the address of the token holder
 * @param expectedBalance - the balance expected to be returned
 * @returns - true if balance matches expectations, and false otherwise
 */
export async function expectBalancePrivate(
    token: TokenContract,
    address: AztecAddress,
    expectedBalance: bigint
): Promise<boolean> {
    // V3 Migration: simulate() now requires { from } options argument
    const empiricalBalance = await token
        .methods
        .balance_of_private(address)
        .simulate({ from: address });
  console.log({empiricalBalance, expectedBalance})
    return empiricalBalance === expectedBalance;
}

export const getTokenContract = async (
    pxe: PXE,
    caller: Wallet,
    callerAddress: AztecAddress, // V3: Wallet doesn't have getAddress()
    tokenAddress: AztecAddress,
    aztecRpcUrl: string = "http://localhost:8080"
): Promise<TokenContract> => {
    const node = createAztecNodeClient(aztecRpcUrl);

    const contractInstance = await node.getContract(tokenAddress);
    if (!contractInstance) {
        throw new Error(`No instance for token contract at ${tokenAddress.toString()} found!`);
    }
    await pxe.registerContract({
        instance: contractInstance,
        artifact: TokenContractArtifact
    });
    const token = TokenContract.at(tokenAddress, caller);
    // V3 Migration: simulate() now requires { from } options argument
    await token.methods.sync_private_state().simulate({ from: callerAddress });
    return token;
};

export const getEscrowContract = async (
    pxe: PXE,
    caller: Wallet,
    callerAddress: AztecAddress, // V3: Wallet doesn't have getAddress()
    escrowAddress: AztecAddress,
    contractInstance: ContractInstanceWithAddress,
    escrowSecretKey: Fr,
    escrowPartialAddress: Fr
): Promise<CardEscrowContract> => {
    // register contract & contract account
    await pxe.registerContract({
        instance: contractInstance,
        artifact: CardEscrowContractArtifact
    });
    await pxe.registerAccount(escrowSecretKey, escrowPartialAddress);
    await pxe.registerSender(escrowAddress);
    const escrow = CardEscrowContract.at(escrowAddress, caller);
    // V3 Migration: simulate() now requires { from } options argument
    await escrow.methods.sync_private_state().simulate({ from: callerAddress });
    return escrow;
};

/**
 * Validates that a claimed contract address matches the address computed from the contract instance
 *
 * @param claimedAddress - The address claimed by the user
 * @param instance - The contract instance to validate
 * @returns - True if the addresses match, false otherwise
 */
export const validateContractAddress = async (
  claimedAddress: AztecAddress,
  instance: ContractInstanceWithAddress,
): Promise<boolean> => {
  const computed = await computeContractAddressFromInstance(instance);
  return computed.equals(claimedAddress);
}
