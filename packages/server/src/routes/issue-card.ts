import { Elysia, t } from "elysia";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { TokenContractArtifact } from "@aztec-card/contracts";
import { CardUserClient, createExportData } from "@aztec-card/sdk";
import type { OperatorContext } from "../setup";

const registeredTokens = new Set<string>();

export function issueCardRoute(ctx: OperatorContext) {
  return new Elysia().post(
    "/api/issue-card",
    async ({ body }) => {
      const { tokenAddress, initialSpendLimit } = body;
      const tokenAddr = AztecAddress.fromString(tokenAddress);

      // Auto-register token on operator wallet if needed
      if (!registeredTokens.has(tokenAddress)) {
        const tokenMeta = await ctx.wallet.getContractMetadata(tokenAddr);
        if (!tokenMeta.contractInstance) {
          throw new Error(`Token contract not found at ${tokenAddress}`);
        }
        await ctx.wallet.registerContract(tokenMeta.contractInstance, TokenContractArtifact);
        registeredTokens.add(tokenAddress);
      }

      // Use a temporary CardUserClient with operator wallet to deploy the escrow
      // The operator acts as the deployer but the escrow is for the user
      const schnorrPubkey = await ctx.client.getPublicKey();

      // Create a dummy signature provider since we won't use signed operations here
      const dummyProvider = {
        signWithdraw: async () => Buffer.alloc(0),
        signSpendLimitChange: async () => Buffer.alloc(0),
      };

      const deployer = new CardUserClient({
        wallet: ctx.wallet,
        from: ctx.feePayerAddress,
        signatureProvider: dummyProvider,
      });

      const { contract, secretKey } = await deployer.createEscrow({
        tokenAddress: tokenAddr,
        operatorAddress: ctx.address,
        operatorSchnorrPubkey: schnorrPubkey,
        spendLimit: BigInt(initialSpendLimit),
      });

      // Build export data for the user
      const metadata = await ctx.wallet.getContractMetadata(contract.address);
      const instance = JSON.stringify(metadata.contractInstance);

      const exportData = createExportData(
        contract.address.toString(),
        secretKey.toString(),
        instance,
        tokenAddress,
        ctx.address.toString(),
      );

      return {
        exportData,
        schnorrPubkey: {
          x: schnorrPubkey.x.toString(),
          y: schnorrPubkey.y.toString(),
        },
      };
    },
    {
      body: t.Object({
        tokenAddress: t.String(),
        initialSpendLimit: t.String(),
      }),
    }
  );
}
