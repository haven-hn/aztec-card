import {AztecNode, createAztecNodeClient, waitForNode} from "@aztec/aztec.js/node";
import {registerInitialLocalNetworkAccountsInWallet, TestWallet} from "@aztec/test-wallet/server";
import {Wallet} from "@aztec/aztec.js/wallet";
import {AztecAddress} from "@aztec/aztec.js/addresses";
import {Contract, type SendInteractionOptions, type WaitOpts} from "@aztec/aztec.js/contracts";
import {
  CardEscrowContract,
  CardEscrowContractArtifact, deployTokenContractWithMinter,
  SIGNED_ACTION_TYPE, TOKEN_METADATA, TokenContractArtifact, wad
} from "../src";
import {TokenContract} from "../../artifacts/Token";
import {Fq, Fr} from "@aztec/aztec.js/fields";
import {deriveKeys} from "@aztec/stdlib/keys";
import {computePartialAddress} from "@aztec/stdlib/contract";
import {Schnorr} from "@aztec/foundation/crypto/schnorr";
import {TestDateProvider} from "@aztec/foundation/timer";
import {EthCheatCodes, RollupCheatCodes} from "@aztec/ethereum/test";
import {poseidon2Hash} from "@aztec/foundation/crypto/poseidon";

interface OperatorSignedMessage {
  nonce: Fr,
  value: bigint,
  action: "withdraw" | "spendLimit",
  escrowAddress: AztecAddress,
}

class Operator {
  private readonly schnorr: Schnorr;
  private readonly signingKey: Fq;

  constructor(signingKey: Fq) {
    this.schnorr = new Schnorr();
    this.signingKey = signingKey;
  }

  static random(): Operator {
    return new Operator(Fq.random());
  }

  publicKey() {
    return this.schnorr.computePublicKey(this.signingKey);
  }

  async signEscrowMessage(params: OperatorSignedMessage) {
    const message = await poseidon2Hash([
      params.escrowAddress.toBigInt(),
      params.value,
      params.nonce,
      params.action === "spendLimit" ? 1n : 2n,
    ]).then(message => message.toBuffer());

    const signature = await this.schnorr.constructSignature(
      message,
      this.signingKey
    );

    return signature.toBuffer();
  }
}

const INITIAL_SPEND_LIMIT = wad(1000n, 6n);
const MINT_AMOUNT = wad(10000n, 6n);

let node: AztecNode;
let wallet: TestWallet;
let tokenContract: TokenContract;

let minterAddress: AztecAddress;
let userAddress: AztecAddress;
let operatorAddress: AztecAddress;

const deployEscrow = async (opts: {
  wallet: Wallet,
  tokenAddress: AztecAddress,
  operatorAddress: AztecAddress,
  operatorSchnorrPubkey: { x: bigint, y: bigint },
  spendLimit: bigint,
}) => {
  const {
    wallet,
    spendLimit,
    tokenAddress,
    operatorAddress,
    operatorSchnorrPubkey,
  } = opts;
  const contractSecretKey = Fr.random();
  const contractPublicKeys = (await deriveKeys(contractSecretKey)).publicKeys;

  const contractDeployment = Contract.deployWithPublicKeys(
    contractPublicKeys,
    wallet,
    CardEscrowContractArtifact,
    [
      tokenAddress,
      operatorAddress,
      operatorSchnorrPubkey.x,
      operatorSchnorrPubkey.y,
      spendLimit
    ],
  );

  const escrowInstance = await contractDeployment.getInstance();
  const partialAddress = await computePartialAddress(escrowInstance);
  await wallet.registerContract(
    escrowInstance,
    CardEscrowContractArtifact,
    contractSecretKey
  );

  const contract = await contractDeployment
    .send({ from: userAddress })
    .deployed();

  return {
    contract: contract as CardEscrowContract,
    secretKey: contractSecretKey,
    partialAddress,
  };
};

const depositToEscrow = async (opt: {
  escrow: CardEscrowContract,
  caller: Wallet,
  callerAddress: AztecAddress,
  token: TokenContract,
  amount: bigint,
  opts: { send: SendInteractionOptions, wait?: WaitOpts }
}) => {
  const {escrow, caller, callerAddress, token, amount, opts } = opt;

  const nonce = Fr.random();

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

  const receipt = await escrow
    .methods
    .deposit(amount, nonce)
    .with({ authWitnesses: [authwit], })
    .send(opts.send)
    .wait(opts.wait);

  return receipt.txHash;
}

const getBalance = async (opts: { contract: TokenContract, address: AztecAddress }) =>
  await opts.contract
    .methods
    .balance_of_private(opts.address)
    .simulate({ from: opts.address });

const computeEpoch = async () => {
  const { L1_RPC_URL = `http://localhost:8545` } = process.env;
  const dateProvider = new TestDateProvider();
  const eth = new EthCheatCodes([L1_RPC_URL], dateProvider);
  const timestamp = Number(await eth.timestamp());
  return new Fr(Math.floor(timestamp / 86400));
}

const buildSignedEscrowMessage = async (opt: {
  signingKey: Fq,
  contractAddress: AztecAddress,
  value: bigint,
  nonce: Fr,
  action: SIGNED_ACTION_TYPE }
) => {
  const { signingKey, contractAddress, value, nonce, action } = opt;
  const { Schnorr } = await import("@aztec/foundation/crypto/schnorr");
  const schnorr = new Schnorr();

  const message = await poseidon2Hash([
    contractAddress.toBigInt(),
    value,
    nonce,
    action === "spendLimit" ? 1n : 2n,
  ]).then(message => message.toBuffer());

  const signature = await schnorr.constructSignature(message, signingKey);
  return signature.toBuffer();
}

beforeAll(async () => {
  node = createAztecNodeClient("http://localhost:8080");
  await waitForNode(node);
  wallet = await TestWallet.create(node);

  const accounts = await registerInitialLocalNetworkAccountsInWallet(wallet);
  [minterAddress, userAddress, operatorAddress] = accounts;

  tokenContract = await deployTokenContractWithMinter(
    TOKEN_METADATA.usdc,
    wallet,
    minterAddress,
    { deploy: { from: minterAddress } }
  );
});

test("escrow operator", async () => {
  const operator = Operator.random();
  const schnorrPubkey = await operator.publicKey();

  const {contract: escrow} = await deployEscrow({
    wallet,
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: schnorrPubkey.toBigInts(),
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  await tokenContract
    .withWallet(wallet)
    .methods.mint_to_private(userAddress, MINT_AMOUNT)
    .send({ from: minterAddress })
    .wait();

  await depositToEscrow({
    escrow,
    caller: wallet,
    callerAddress: userAddress,
    amount: MINT_AMOUNT,
    token: tokenContract,
    opts: {send: {from: userAddress}}
  });

  const userBalance = await getBalance({contract: tokenContract, address: userAddress});
  expect(userBalance).toBe(0n);

  const escrowBalance = await getBalance({contract: tokenContract, address: escrow.address});
  expect(escrowBalance).toBe(MINT_AMOUNT);

  const epoch = await computeEpoch();
  const spendAmount = INITIAL_SPEND_LIMIT / 2n;
  await escrow
    .withWallet(wallet)
    .methods.spend(spendAmount, epoch)
    .send({ from: operatorAddress })
    .wait();

  const newEscrowBalance = await getBalance({contract: tokenContract, address: escrow.address});
  expect(newEscrowBalance).toBe(MINT_AMOUNT - spendAmount);
});

test("escrow user", async () => {
  const operator = Operator.random();
  const schnorrPubkey = await operator.publicKey();

  const {contract: escrow} = await deployEscrow({
    wallet,
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: schnorrPubkey.toBigInts(),
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  await tokenContract
    .withWallet(wallet)
    .methods.mint_to_private(userAddress, MINT_AMOUNT)
    .send({ from: minterAddress })
    .wait();

  await depositToEscrow({
    escrow,
    caller: wallet,
    callerAddress: userAddress,
    amount: MINT_AMOUNT,
    token: tokenContract,
    opts: {send: {from: userAddress}}
  });

  const userBalance = await getBalance({contract: tokenContract, address: userAddress});
  expect(userBalance).toBe(0n);

  const escrowBalance = await getBalance({contract: tokenContract, address: escrow.address});
  expect(escrowBalance).toBe(MINT_AMOUNT);

  const newSpendLimit = wad(500n, 6n);
  let nonce = await escrow.withWallet(wallet).methods.get_nonce().simulate({ from: operatorAddress });

  let signature = await operator.signEscrowMessage({
    escrowAddress: escrow.address,
    nonce,
    value: newSpendLimit,
    action: "spendLimit"
  })

  await escrow
    .withWallet(wallet)
    .methods
    .change_spend_limit(newSpendLimit, Array.from(signature))
    .send({ from: userAddress })
    .wait();

  const withdrawAmount = wad(200n, 6n);
  nonce = await escrow.withWallet(wallet).methods.get_nonce().simulate({ from: operatorAddress });

  signature = await operator.signEscrowMessage({
    escrowAddress: escrow.address,
    nonce,
    value: withdrawAmount,
    action: "withdraw"
  })

  await escrow
    .withWallet(wallet)
    .methods
    .withdraw(withdrawAmount, Array.from(signature))
    .send({ from: userAddress })
    .wait();

  const newBalance = await getBalance({contract: tokenContract, address: escrow.address});
  expect(newBalance).toBe(escrowBalance - withdrawAmount);
});
