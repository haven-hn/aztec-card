import { Elysia, t } from "elysia";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import type { OperatorContext } from "../setup";

export function signLimitRoute(ctx: OperatorContext) {
  return new Elysia().post(
    "/api/sign-limit",
    async ({ body }) => {
      const { escrowAddress, newLimit } = body;

      const signature = await ctx.client.signSpendLimitChange(
        AztecAddress.fromString(escrowAddress),
        BigInt(newLimit),
      );

      return { signature: Array.from(signature) };
    },
    {
      body: t.Object({
        escrowAddress: t.String(),
        newLimit: t.String(),
      }),
    }
  );
}
