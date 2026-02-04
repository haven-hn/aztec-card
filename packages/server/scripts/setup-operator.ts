import { createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { TestWallet, registerInitialLocalNetworkAccountsInWallet } from "@aztec/test-wallet/server";
import { writeFileSync } from "fs";
import { join } from "path";
import { Fr, Fq } from "@aztec/aztec.js/fields";

const PXE_URL = process.env.AZTEC_PXE_URL || "http://localhost:8080";

async function main() {
  console.log(`Connecting to node at ${PXE_URL}...`);
  const node = createAztecNodeClient(PXE_URL);
  await waitForNode(node);

  console.log("Creating wallet...");
  const wallet = await TestWallet.create(node);

  // Register pre-funded initial accounts so one can pay deployment fees
  const initialAccounts = await registerInitialLocalNetworkAccountsInWallet(wallet);
  const feePayerAddress = initialAccounts[0];
  console.log(`Fee payer: ${feePayerAddress.toString()}`);

  // Generate random operator keys
  const secret = Fr.random();
  const signingKey = Fq.random();
  const salt = Fr.random();

  console.log("Creating and registering operator account...");
  const accountManager = await wallet.createSchnorrAccount(secret, salt, signingKey);

  console.log("Deploying operator account...");
  const deployMethod = await accountManager.getDeployMethod();
  await deployMethod
    .send({ from: feePayerAddress })
    .wait();

  const address = accountManager.address;

  console.log(`\nOperator deployed:`);
  console.log(`  Address: ${address.toString()}`);
  console.log(`  Secret Key: ${secret.toString()}`);
  console.log(`  Signing Key: ${signingKey.toString()}`);
  console.log(`  Salt: ${salt.toString()}`);

  const envContent = [
    `AZTEC_PXE_URL=${PXE_URL}`,
    `OPERATOR_SECRET_KEY=${secret.toString()}`,
    `OPERATOR_SIGNING_KEY=${signingKey.toString()}`,
    `OPERATOR_SALT=${salt.toString()}`,
  ].join("\n");

  const envPath = join(import.meta.dir, "..", ".env");
  writeFileSync(envPath, envContent + "\n");
  console.log(`\n.env written to ${envPath}`);
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
