import { Elysia, t } from "elysia";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import type { OperatorContext } from "../setup";

export function spendRoute(ctx: OperatorContext) {
  return new Elysia().post(
    "/api/spend",
    async ({ body }) => {
      const { escrowAddress, amount } = body;

      const txHash = await ctx.client.spend(
        AztecAddress.fromString(escrowAddress),
        BigInt(amount),
      );

      return {
        success: true,
        txHash: txHash.toString(),
      };
    },
    {
      body: t.Object({
        escrowAddress: t.String(),
        amount: t.String(),
      }),
    }
  );
}
