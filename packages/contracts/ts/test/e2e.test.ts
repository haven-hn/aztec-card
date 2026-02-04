import { Fr, Fq } from "@aztec/aztec.js/fields";
import { createAztecNodeClient, waitForNode, type AztecNode } from "@aztec/aztec.js/node";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { L1FeeJuicePortalManager } from "@aztec/aztec.js/ethereum";
import { Schnorr } from "@aztec/foundation/crypto/schnorr";
import { TestWallet, registerInitialLocalNetworkAccountsInWallet } from "@aztec/test-wallet/server";
import {
  deployEscrowContract,
  deployTokenContractWithMinter,
  wad,
  depositToEscrow,
  getFeeJuicePortalManager,
  TOKEN_METADATA,
  expectBalancePrivate,
  CardEscrowContract,
  TokenContract,
  setupAccountWithFeeClaim,
  createCheatCodes,
  buildSignedEscrowMessage,
  type CheatCodes
} from "../src";

// V3: CheatCodes type from ../src (custom type combining EthCheatCodes + RollupCheatCodes)
export const computeEpoch = async (cc: CheatCodes): Promise<Fr> => {
  const timestamp = await cc.aztec.timestamp();
  return new Fr(Math.floor(timestamp / 86400));
}

/**
 * V3 Test Pattern:
 * 1. Create AztecNode client with createAztecNodeClient()
 * 2. Wait for node with waitForNode()
 * 3. Create TestWallet with TestWallet.create(node)
 * 4. Register initial accounts with registerInitialLocalNetworkAccountsInWallet(wallet)
 * 5. Use { from: address } pattern for all send/simulate operations
 */

describe("Private Transfer Demo Test", () => {
  let node: AztecNode;
  let wallet: TestWallet;
  let cc: CheatCodes;

  // V3: registerInitialLocalNetworkAccountsInWallet returns AztecAddress[]
  let minterAddress: AztecAddress;
  let userAddress: AztecAddress;
  let operatorAddress: AztecAddress;

  let escrowMasterKey: Fr;

  let escrow: CardEscrowContract;
  let usdc: TokenContract;

  let operatorFeeJuicePortalManager: L1FeeJuicePortalManager;

  const INITIAL_SPEND_LIMIT = wad(1000n, 6n);
  const MINT_AMOUNT = wad(10000n, 6n);

  const PXE_URL = process.env.PXE_URL || "http://localhost:8080";

  beforeAll(async () => {
    // V3: Create node client and wait for it
    node = createAztecNodeClient(PXE_URL);
    await waitForNode(node);
    cc = await createCheatCodes(node);

    // V3: Create TestWallet - this implements the Wallet interface
    wallet = await TestWallet.create(node);

    // V3: Register pre-funded accounts from local network
    const accounts = await registerInitialLocalNetworkAccountsInWallet(wallet);
    [minterAddress, userAddress, operatorAddress] = accounts;

    // Deploy USDC token with minter as admin
    usdc = await deployTokenContractWithMinter(
      TOKEN_METADATA.usdc,
      wallet,
      minterAddress,
      { deploy: { from: minterAddress } }
    );
  });

  beforeEach(async () => {
    await usdc
      .withWallet(wallet)
      .methods.mint_to_private(userAddress, MINT_AMOUNT)
      .send({ from: minterAddress })
      .wait();
  })

  test("e2e by signature", async () => {
    const signingKey = Fq.random();
    const schnorr = new Schnorr();
    const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());

    // V3: deployEscrowContract needs PXE - access via protected property workaround
    // TestWallet extends BaseWallet which has protected pxe property
    // We can access it through (wallet as any).pxe or refactor deployEscrowContract
    const pxe = (wallet as any).pxe;

    ({ contract: escrow, secretKey: escrowMasterKey } = await deployEscrowContract(
      pxe,
      wallet,
      usdc.address,
      operatorAddress,
      schnorrPubkey,
      INITIAL_SPEND_LIMIT,
      { deploy: { from: userAddress } }
    ));

    //// change spend limit privately in one transaction
    const spendLimitChange = wad(2000n, 6n);

    // V3: simulate() requires { from: address }
    let nonce = await escrow.withWallet(wallet).methods.get_nonce().simulate({ from: operatorAddress });

    const signature = await buildSignedEscrowMessage(
      signingKey,
      escrow.address,
      spendLimitChange,
      nonce,
      "spendLimit"
    ).then(sig => Array.from(sig));

    await escrow
      .withWallet(wallet)
      .methods
      .change_spend_limit(spendLimitChange, signature)
      .send({ from: userAddress })
      .wait();

    // check new spend limit
    const spendLimit = await escrow.withWallet(wallet).methods.get_spend_limit().simulate({ from: userAddress }) as bigint;
    expect(spendLimit).toBe(spendLimitChange);

    // deposit some tokens into the escrow
    // V3: depositToEscrow signature: (escrow, wallet, callerAddress, token, amount, opts)
    await depositToEscrow(
      escrow,
      wallet,
      userAddress,
      usdc,
      MINT_AMOUNT,
      { send: { from: userAddress } }
    );

    // withdraw from the escrow by signature
    const withdrawAmount = wad(1000n, 6n);
    nonce = await escrow.withWallet(wallet).methods.get_nonce().simulate({ from: operatorAddress });
    const withdrawSignature = await buildSignedEscrowMessage(
      signingKey,
      escrow.address,
      withdrawAmount,
      nonce,
      "withdraw"
    ).then(sig => Array.from(sig));

    await escrow
      .withWallet(wallet)
      .methods
      .withdraw(withdrawAmount, withdrawSignature)
      .send({ from: userAddress })
      .wait();

    // check balances after withdrawal
    // User deposited ALL tokens, then withdrew withdrawAmount back
    // User balance: withdrawAmount (what they got back)
    // Escrow balance: MINT_AMOUNT - withdrawAmount (what remains)
    expect(
      await expectBalancePrivate(usdc, userAddress, withdrawAmount)
    ).toBeTruthy();
    expect(await expectBalancePrivate(usdc, escrow.address, MINT_AMOUNT - withdrawAmount)).toBeTruthy();
  })

  test("e2e with operator spending", async () => {
    const signingKey = Fq.random();
    const schnorr = new Schnorr();
    const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());
    const pxe = (wallet as any).pxe;

    // Query current balances at the start (accounts for state from previous tests)
    const userBalanceBefore = await usdc.methods.balance_of_private(userAddress)
      .simulate({ from: userAddress }) as bigint;
    const operatorBalanceBefore = await usdc.methods.balance_of_private(operatorAddress)
      .simulate({ from: operatorAddress }) as bigint;

    // Deploy escrow contract
    ({ contract: escrow, secretKey: escrowMasterKey } = await deployEscrowContract(
      pxe,
      wallet,
      usdc.address,
      operatorAddress,
      schnorrPubkey,
      INITIAL_SPEND_LIMIT,
      { deploy: { from: userAddress } }
    ));

    // Check escrow starts with 0
    expect(await expectBalancePrivate(usdc, escrow.address, 0n)).toBeTruthy();

    // Deposit MINT_AMOUNT tokens into the escrow
    await depositToEscrow(
      escrow,
      wallet,
      userAddress,
      usdc,
      MINT_AMOUNT,
      { send: { from: userAddress } }
    );

    // Check balances after deposit (user lost MINT_AMOUNT, escrow gained MINT_AMOUNT)
    expect(await expectBalancePrivate(usdc, userAddress, userBalanceBefore - MINT_AMOUNT)).toBeTruthy();
    expect(await expectBalancePrivate(usdc, escrow.address, MINT_AMOUNT)).toBeTruthy();

    // Spend some tokens from the escrow twice
    const epoch = await computeEpoch(cc);

    await escrow
      .withWallet(wallet)
      .methods.spend(INITIAL_SPEND_LIMIT / 2n, epoch)
      .send({ from: operatorAddress })
      .wait();

    await escrow
      .withWallet(wallet)
      .methods.spend(INITIAL_SPEND_LIMIT / 2n, epoch)
      .send({ from: operatorAddress })
      .wait();

    // Check final balances
    // Escrow: started with MINT_AMOUNT, spent INITIAL_SPEND_LIMIT
    // Operator: gained INITIAL_SPEND_LIMIT from escrow
    expect(await expectBalancePrivate(usdc, escrow.address, MINT_AMOUNT - INITIAL_SPEND_LIMIT)).toBeTruthy();
    expect(await expectBalancePrivate(usdc, operatorAddress, operatorBalanceBefore + INITIAL_SPEND_LIMIT)).toBeTruthy();
  });
});
