import { Elysia } from "elysia";
import type { OperatorContext } from "../setup";

export function operatorInfoRoute(ctx: OperatorContext) {
  return new Elysia().get("/api/operator", async () => {
    const schnorrPubkey = await ctx.client.getPublicKey();
    return {
      address: ctx.address.toString(),
      schnorrPubkey: {
        x: schnorrPubkey.x.toString(),
        y: schnorrPubkey.y.toString(),
      },
    };
  });
}
