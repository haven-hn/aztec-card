import { AztecNode, createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { registerInitialLocalNetworkAccountsInWallet, TestWallet } from "@aztec/test-wallet/server";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { Fq } from "@aztec/aztec.js/fields";
import { Schnorr } from "@aztec/foundation/crypto/schnorr";
import {
  deployTokenContractWithMinter,
  TOKEN_METADATA,
  TokenContract,
  wad,
} from "@aztec-card/contracts";
import {
  CardUserClient,
  CardOperatorClient,
  LocalSignatureProvider,
  createExportData,
} from "../../src";

const INITIAL_SPEND_LIMIT = wad(1000n, 6n);
const MINT_AMOUNT = wad(10000n, 6n);

let node: AztecNode;
let wallet: TestWallet;
let tokenContract: TokenContract;

let minterAddress: AztecAddress;
let userAddress: AztecAddress;
let operatorAddress: AztecAddress;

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
    { deploy: { from: minterAddress } },
  );
});

test("CardOperatorClient: spend from escrow", async () => {
  const signingKey = Fq.random();
  const schnorr = new Schnorr();
  const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());

  // Create operator client
  const operatorClient = new CardOperatorClient({
    wallet,
    from: operatorAddress,
    signingKey,
    node,
  });

  // User creates escrow via CardUserClient
  const signatureProvider = new LocalSignatureProvider(signingKey, wallet);
  const userClient = new CardUserClient({
    wallet,
    from: userAddress,
    signatureProvider,
  });

  const { contract: escrow, secretKey } = await userClient.createEscrow({
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: schnorrPubkey,
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  // Mint tokens to user
  await tokenContract
    .withWallet(wallet)
    .methods.mint_to_private(userAddress, MINT_AMOUNT)
    .send({ from: minterAddress })
    .wait();

  // User deposits
  await userClient.deposit(escrow.address, tokenContract.address, MINT_AMOUNT);

  // Verify balances
  const userBalance = await userClient.getBalance(tokenContract.address);
  expect(userBalance).toBe(0n);

  const escrowBalance = await userClient.getEscrowBalance(escrow.address, tokenContract.address);
  expect(escrowBalance).toBe(MINT_AMOUNT);

  // Operator spends half the limit
  const spendAmount = INITIAL_SPEND_LIMIT / 2n;
  await operatorClient.spend(escrow.address, spendAmount);

  const newEscrowBalance = await operatorClient.getEscrowBalance(escrow.address, tokenContract.address);
  expect(newEscrowBalance).toBe(MINT_AMOUNT - spendAmount);
});

test("CardUserClient: change spend limit and withdraw with signatures", async () => {
  const signingKey = Fq.random();
  const schnorr = new Schnorr();
  const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());

  // LocalSignatureProvider simulates what the server would do
  const signatureProvider = new LocalSignatureProvider(signingKey, wallet);

  const userClient = new CardUserClient({
    wallet,
    from: userAddress,
    signatureProvider,
  });

  const { contract: escrow } = await userClient.createEscrow({
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: schnorrPubkey,
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  // Mint and deposit
  await tokenContract
    .withWallet(wallet)
    .methods.mint_to_private(userAddress, MINT_AMOUNT)
    .send({ from: minterAddress })
    .wait();

  await userClient.deposit(escrow.address, tokenContract.address, MINT_AMOUNT);

  const escrowBalance = await userClient.getEscrowBalance(escrow.address, tokenContract.address);
  expect(escrowBalance).toBe(MINT_AMOUNT);

  // Change spend limit (uses signatureProvider internally)
  const newSpendLimit = wad(500n, 6n);
  await userClient.changeSpendLimit(escrow.address, newSpendLimit);

  const limit = await userClient.getSpendLimit(escrow.address);
  expect(limit).toBe(newSpendLimit);

  // Withdraw (uses signatureProvider internally)
  const withdrawAmount = wad(200n, 6n);
  await userClient.withdraw(escrow.address, withdrawAmount);

  const newBalance = await userClient.getEscrowBalance(escrow.address, tokenContract.address);
  expect(newBalance).toBe(escrowBalance - withdrawAmount);
});

test("CardOperatorClient: sign and validate escrow", async () => {
  const signingKey = Fq.random();

  const operatorClient = new CardOperatorClient({
    wallet,
    from: operatorAddress,
    signingKey,
    node,
  });

  // Verify getPublicKey matches what Schnorr generates
  const pubkey = await operatorClient.getPublicKey();
  const schnorr = new Schnorr();
  const expectedPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());
  expect(pubkey.x).toBe(expectedPubkey.x);
  expect(pubkey.y).toBe(expectedPubkey.y);

  // Create escrow for validation test
  const signatureProvider = new LocalSignatureProvider(signingKey, wallet);
  const userClient = new CardUserClient({
    wallet,
    from: userAddress,
    signatureProvider,
  });

  const { contract: escrow } = await userClient.createEscrow({
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: pubkey,
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  // Validate escrow config
  const isValid = await operatorClient.validateEscrow(escrow.address, {
    tokenAddress: tokenContract.address,
    operatorAddress,
  });
  expect(isValid).toBe(true);

  // Validate with wrong address
  const isInvalid = await operatorClient.validateEscrow(escrow.address, {
    tokenAddress: tokenContract.address,
    operatorAddress: userAddress, // wrong
  });
  expect(isInvalid).toBe(false);
});

test("CardUserClient: export and import escrow", async () => {
  const signingKey = Fq.random();
  const schnorr = new Schnorr();
  const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());

  const signatureProvider = new LocalSignatureProvider(signingKey, wallet);
  const userClient = new CardUserClient({
    wallet,
    from: userAddress,
    signatureProvider,
  });

  const { contract: escrow, secretKey } = await userClient.createEscrow({
    tokenAddress: tokenContract.address,
    operatorAddress,
    operatorSchnorrPubkey: schnorrPubkey,
    spendLimit: INITIAL_SPEND_LIMIT,
  });

  // Build export data
  const metadata = await wallet.getContractMetadata(escrow.address);
  const instance = JSON.stringify(metadata.contractInstance);

  const exportData = createExportData(
    escrow.address.toString(),
    secretKey.toString(),
    instance,
    tokenContract.address.toString(),
    operatorAddress.toString(),
  );

  // Import on operator side
  const operatorClient = new CardOperatorClient({
    wallet,
    from: operatorAddress,
    signingKey,
    node,
  });

  const imported = await operatorClient.importEscrow(exportData);
  expect(imported.address.toString()).toBe(escrow.address.toString());

  // Verify nonce is readable after import
  const nonce = await operatorClient.getNonce(escrow.address);
  expect(nonce).toBeDefined();
});
