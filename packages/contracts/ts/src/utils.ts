import { AztecAddress } from "@aztec/aztec.js/addresses";
import { Fr, Fq } from "@aztec/aztec.js/fields";
import { createAztecNodeClient, waitForNode, type AztecNode } from "@aztec/aztec.js/node";
// Schnorr is imported dynamically to prevent bundling native Node.js modules
import { EthCheatCodes, RollupCheatCodes } from "@aztec/ethereum/test";
import { TestDateProvider } from "@aztec/foundation/timer";
import { SIGNED_ACTION_TYPE } from "./constants";
import { poseidon2Hash } from "@aztec/foundation/crypto/poseidon";

// V3 Migration: PXE client replaced with AztecNode client
export const createPXE = async (id: number = 0) => {
    const { BASE_PXE_URL = `http://localhost` } = process.env;
    const url = `${BASE_PXE_URL}:${8080 + id}`;
    const node = createAztecNodeClient(url);
    await waitForNode(node);
    return node;
};

// V3 Migration: CheatCodes split into EthCheatCodes + RollupCheatCodes
export type CheatCodes = {
    eth: EthCheatCodes;
    rollup: RollupCheatCodes;
    aztec: { timestamp: () => Promise<number> };
};

export const createCheatCodes = async (node: AztecNode): Promise<CheatCodes> => {
    const { L1_RPC_URL = `http://localhost:8545` } = process.env;
    const dateProvider = new TestDateProvider();
    const { l1ContractAddresses } = await node.getNodeInfo();
    const eth = new EthCheatCodes([L1_RPC_URL], dateProvider);
    const rollup = RollupCheatCodes.create([L1_RPC_URL], l1ContractAddresses, dateProvider);
    return {
        eth,
        rollup,
        // Compatibility shim for cc.aztec.timestamp()
        aztec: {
            timestamp: async () => Number(await eth.timestamp()),
        },
    };
}

export const wad = (n: bigint = 1n, decimals: bigint = 18n) =>
    n * 10n ** decimals;


export const isTestnet = async (node: AztecNode): Promise<boolean> => {
    const chainId = (await node.getNodeInfo()).l1ChainId;
    return chainId === 11155111; // Sepolia testnet
}

export const buildSignedEscrowMessage = async (
    signingKey: Fq,
    contractAddress: AztecAddress,
    value: bigint,
    nonce: Fr,
    action: SIGNED_ACTION_TYPE
): Promise<Buffer> =>  {
    // Dynamic import to prevent bundling native Node.js crypto modules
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

export const computeEpoch = async (node: AztecNode): Promise<bigint> => {
    const block = await node.getBlock(await node.getBlockNumber());
    if (!block) throw new Error("No block found");
    const timestamp = block.header.globalVariables.timestamp;
    return timestamp / 86400n;
}