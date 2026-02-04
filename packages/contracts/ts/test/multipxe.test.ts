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
 * V3 Test Pattern (Multi-PXE):
 * For multi-PXE tests, each user needs their own TestWallet instance.
 * Each TestWallet creates its own PXE internally.
 */

describe("Multi-PXE Private Transfer Demo Test", () => {
    let node: AztecNode;
    let userWallet: TestWallet;
    let operatorWallet: TestWallet;
    let cc: CheatCodes;

    // V3: registerInitialLocalNetworkAccountsInWallet returns AztecAddress[]
    let minterAddress: AztecAddress;
    let userAddress: AztecAddress;
    let operatorAddress: AztecAddress;

    let escrowMasterKey: Fr;
    let escrowPartialAddress: Fr;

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

        // V3: Create separate TestWallet instances for user and operator
        // Each TestWallet has its own PXE for private state isolation
        userWallet = await TestWallet.create(node);
        operatorWallet = await TestWallet.create(node);

        // V3: Register pre-funded accounts on both wallets
        const userAccounts = await registerInitialLocalNetworkAccountsInWallet(userWallet);
        const operatorAccounts = await registerInitialLocalNetworkAccountsInWallet(operatorWallet);

        // Use same addresses but different wallets for isolation
        [minterAddress, userAddress, operatorAddress] = userAccounts;

        // Deploy USDC token with minter as admin (using user wallet)
        usdc = await deployTokenContractWithMinter(
            TOKEN_METADATA.usdc,
            userWallet,
            minterAddress,
            { deploy: { from: minterAddress } }
        );

        // Register the token contract on operator wallet
        const operatorPxe = (operatorWallet as any).pxe;
        const tokenInstance = await node.getContract(usdc.address);
        if (!tokenInstance) throw new Error("Token contract not found on node");
        await operatorPxe.registerContract({
            instance: tokenInstance,
            artifact: usdc.artifact
        });

        // Mint tokens to user for testing
        await usdc
            .withWallet(userWallet)
            .methods.mint_to_private(userAddress, MINT_AMOUNT)
            .send({ from: minterAddress })
            .wait();
    });

    test("multi-pxe escrow key isolation", async () => {
        const signingKey = Fq.random();
        const schnorr = new Schnorr();
        const schnorrPubkey = await schnorr.computePublicKey(signingKey).then(p => p.toBigInts());

        const userPxe = (userWallet as any).pxe;

        // Deploy escrow from user wallet
        ({ contract: escrow, secretKey: escrowMasterKey, partialAddress: escrowPartialAddress } = await deployEscrowContract(
            userPxe,
            userWallet,
            usdc.address,
            operatorAddress,
            schnorrPubkey,
            INITIAL_SPEND_LIMIT,
            { deploy: { from: userAddress } }
        ));

        // Register escrow on operator wallet
        const operatorPxe = (operatorWallet as any).pxe;
        const escrowInstance = await node.getContract(escrow.address);
        if (!escrowInstance) throw new Error("Escrow contract not found on node");

        // Register escrow contract
        await operatorPxe.registerContract({
            instance: escrowInstance,
            artifact: escrow.artifact
        });

        // Register escrow account so operator can see escrow's notes
        await operatorPxe.registerAccount(escrowMasterKey, escrowPartialAddress);
        await operatorPxe.registerSender(escrow.address);

        // Deposit tokens from user
        await depositToEscrow(
            escrow,
            userWallet,
            userAddress,
            usdc,
            MINT_AMOUNT,
            { send: { from: userAddress } }
        );

        // Check balances
        expect(await expectBalancePrivate(usdc, userAddress, 0n)).toBeTruthy();
        expect(await expectBalancePrivate(usdc, escrow.address, MINT_AMOUNT)).toBeTruthy();

        // Operator can spend from escrow
        const epoch = await computeEpoch(cc);
        await escrow
            .withWallet(operatorWallet)
            .methods.spend(INITIAL_SPEND_LIMIT, epoch)
            .send({ from: operatorAddress })
            .wait();

        expect(await expectBalancePrivate(usdc, escrow.address, MINT_AMOUNT - INITIAL_SPEND_LIMIT)).toBeTruthy();
        expect(await expectBalancePrivate(usdc, operatorAddress, INITIAL_SPEND_LIMIT)).toBeTruthy();
    });
});
