import { Elysia, t } from "elysia";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import type { OperatorContext } from "../setup";

export function signWithdrawRoute(ctx: OperatorContext) {
  return new Elysia().post(
    "/api/sign-withdraw",
    async ({ body }) => {
      const { escrowAddress, amount } = body;

      const signature = await ctx.client.signWithdraw(
        AztecAddress.fromString(escrowAddress),
        BigInt(amount),
      );

      return { signature: Array.from(signature) };
    },
    {
      body: t.Object({
        escrowAddress: t.String(),
        amount: t.String(),
      }),
    }
  );
}
