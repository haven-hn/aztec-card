import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { setupOperator } from "./setup";
import { signWithdrawRoute } from "./routes/sign-withdraw";
import { signLimitRoute } from "./routes/sign-limit";
import { spendRoute } from "./routes/spend";
import { registerRoute } from "./routes/register";
import { operatorInfoRoute } from "./routes/operator-info";
import { issueCardRoute } from "./routes/issue-card";

const ctx = await setupOperator();

const app = new Elysia()
  .use(cors())
  .onError(({ error }) => {
    console.error(error);
    return {
      error: error instanceof Error ? error.message : "Unknown error",
    };
  })
  .use(operatorInfoRoute(ctx))
  .use(issueCardRoute(ctx))
  .use(signWithdrawRoute(ctx))
  .use(signLimitRoute(ctx))
  .use(spendRoute(ctx))
  .use(registerRoute(ctx))
  .listen(3000);

console.log(`Server running at ${app.server?.hostname}:${app.server?.port}`);
