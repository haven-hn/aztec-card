import { Elysia, t } from "elysia";
import { Fr } from "@aztec/aztec.js/fields";
import { CardEscrowContractArtifact } from "@aztec-card/contracts";
import { ContractInstanceWithAddressSchema } from "@aztec/stdlib/contract";
import type { OperatorContext } from "../setup";

export function registerRoute(ctx: OperatorContext) {
  return new Elysia().post(
    "/api/operator/register",
    async ({ body }) => {
      const { contractSecretKey, contractInstance } = body;

      const instance = ContractInstanceWithAddressSchema.parse(contractInstance);

      await ctx.wallet.registerContract(
        instance,
        CardEscrowContractArtifact,
        Fr.fromString(contractSecretKey)
      );

      return { success: true };
    },
    {
      body: t.Object({
        contractSecretKey: t.String(),
        contractInstance: t.Any(),
      }),
    }
  );
}
