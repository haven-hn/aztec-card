import { AztecAddress } from '@aztec/aztec.js/addresses';
import { Fr } from '@aztec/aztec.js/fields';
import { type Wallet, AccountManager } from '@aztec/aztec.js/wallet';
import { AccountWithSecretKey } from '@aztec/aztec.js/account';
import { L1FeeJuicePortalManager, type L2AmountClaim } from '@aztec/aztec.js/ethereum';
import { SponsoredFeePaymentMethod } from '@aztec/aztec.js/fee';
import { createLogger } from '@aztec/aztec.js/log';
import { type ContractInstanceWithAddress, getContractInstanceFromInstantiationParams } from '@aztec/stdlib/contract';
import { PXE } from '@aztec/pxe/client/bundle';
import { type AztecNode } from '@aztec/aztec.js/node';
import type { LogFn } from '@aztec/foundation/log';
import { SponsoredFPCContract } from '@aztec/noir-contracts.js/SponsoredFPC';
import { SPONSORED_FPC_SALT } from '@aztec/constants';
import { createEthereumChain } from '@aztec/ethereum/chain';
import { createExtendedL1Client } from '@aztec/ethereum/client';
import { deriveStorageSlotInMap } from '@aztec/stdlib/hash';
import { GasSettings } from '@aztec/stdlib/gas';
import { SchnorrAccountContract } from '@aztec/accounts/schnorr';
import { deriveSigningKey } from '@aztec/stdlib/keys';
import { GrumpkinScalar } from '@aztec/foundation/curves/grumpkin';
import { wad } from './utils';

// V3 Migration Note: UserFeeOptions removed - using inline type
type UserFeeOptions = {
  baseFeePadding?: number;
  gasSettings?: GasSettings;
};

export async function getSponsoredFPCInstance(): Promise<ContractInstanceWithAddress> {
  return await getContractInstanceFromInstantiationParams(SponsoredFPCContract.artifact, {
    salt: new Fr(SPONSORED_FPC_SALT),
  });
}

export async function getSponsoredFPCAddress() {
  return (await getSponsoredFPCInstance()).address;
}

// V3 Migration: DeployOptions now requires 'from' and 'fee' fields
// In V3, Wallet doesn't have getAddress() - need to pass address explicitly
export async function setupSponsoredFPC(deployer: Wallet, deployerAddress: AztecAddress, log?: LogFn) {
  const deployed = await SponsoredFPCContract.deploy(deployer)
    .send({
      contractAddressSalt: new Fr(SPONSORED_FPC_SALT),
      universalDeploy: true,
      from: deployerAddress,
      fee: {},
    })
    .deployed();

  log ? log(`SponsoredFPC: ${deployed.address}`) : null;
}

export async function getDeployedSponsoredFPCAddress(pxe: PXE) {
  const fpc = await getSponsoredFPCAddress();
  const contracts = await pxe.getContracts();
  if (!contracts.find(c => c.equals(fpc))) {
    throw new Error('SponsoredFPC not deployed.');
  }
  return fpc;
}

export async function getSponsoredFeePaymentMethod(pxe: PXE) {
  const paymentContract = await getDeployedSponsoredFPCAddress(pxe)
  return new SponsoredFeePaymentMethod(paymentContract)
}

// V3 Migration: Changed PXE to AztecNode - getNodeInfo() and L1FeeJuicePortalManager.new() require AztecNode
export async function getFeeJuicePortalManager(
  node: AztecNode,
  l1RpcUrls: string[] = ["http://localhost:8545"],
  mnemonic: string = "test test test test test test test test test test test junk"
): Promise<L1FeeJuicePortalManager> {
  const { l1ChainId } = await node.getNodeInfo();
  const chain = createEthereumChain(l1RpcUrls, l1ChainId);
  const l1Client = createExtendedL1Client(
    chain.rpcUrls,
    mnemonic,
    chain.chainInfo
  );
  return await L1FeeJuicePortalManager.new(
    node,
    l1Client,
    createLogger("no")
  );
}

// V3 Migration: Changed PXE to AztecNode - protocolContractAddresses now in NodeInfo, getPublicStorageAt on AztecNode
export async function getFeeJuicePublicBalance(
  node: AztecNode,
  owner: AztecAddress
): Promise<bigint> {
  const { protocolContractAddresses } = await node.getNodeInfo();
  const feeJuiceAddress = protocolContractAddresses.feeJuice;
  const slot = await deriveStorageSlotInMap(new Fr(1), owner);
  return (await node.getPublicStorageAt('latest', feeJuiceAddress, slot)).toBigInt();
}

/**
 * Get fee options for high gas environment
 * V3 Migration: Changed PXE to AztecNode - getCurrentBaseFees() on AztecNode
 * @param feePadding - padding base fee gas (no clue what this does tbh)
 * @param feeMultiplier - multiplier for the base fee
 */
export async function getPriorityFeeOptions(
  node: AztecNode,
  feePadding: number,
  feeMultiplier: bigint
): Promise<UserFeeOptions> {
  return {
    baseFeePadding: feePadding,
    gasSettings: GasSettings.default({
      maxFeesPerGas: (await node.getCurrentBaseFees()).mul(feeMultiplier),
    }),
  }
}

/**
 * Sets up an account with a claim
 *
 * V3 Migration Note: Account creation pattern has changed significantly.
 * - getSchnorrAccount replaced with AccountManager.create + SchnorrAccountContract
 * - AccountWalletWithSecretKey replaced with AccountWithSecretKey
 * - AccountManager.create requires an existing Wallet, so we use a signerless approach
 *
 * @param baseWallet A wallet to use for creating the account manager
 * @param feeJuicePortalManager L1FeeJuicePortalManager instance
 * @returns
 *      - account: the account that was created
 *      - wallet: the wallet with secret key
 *      - claim: the claim to make once enough blocks have passed
 */
export const setupAccountWithFeeClaim = async (
    baseWallet: Wallet,
    feeJuicePortalManager: L1FeeJuicePortalManager
): Promise<{
    account: AccountManager,
    wallet: AccountWithSecretKey,
    claim: L2AmountClaim,
}> => {
    const masterKey = Fr.random();
    const signingKey = deriveSigningKey(masterKey) as unknown as GrumpkinScalar;
    const accountContract = new SchnorrAccountContract(signingKey);
    const account = await AccountManager.create(
        baseWallet,
        masterKey,
        accountContract,
        Fr.random() // salt
    );
    const wallet = await account.getAccount();
    const claim = await feeJuicePortalManager.bridgeTokensPublic(
        account.address,
        wad(1n),
        true
    );

    return { account, wallet, claim };
}
