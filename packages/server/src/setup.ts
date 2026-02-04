import { createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { Fr, Fq } from "@aztec/aztec.js/fields";
import { TestWallet, registerInitialLocalNetworkAccountsInWallet } from "@aztec/test-wallet/server";
import type { AztecNode } from "@aztec/aztec.js/node";
import type { AztecAddress } from "@aztec/aztec.js/addresses";
import { CardOperatorClient } from "@aztec-card/sdk";

export interface OperatorContext {
  node: AztecNode;
  wallet: TestWallet;
  address: AztecAddress;
  feePayerAddress: AztecAddress;
  client: CardOperatorClient;
}

export async function setupOperator(): Promise<OperatorContext> {
  const pxeUrl = process.env.AZTEC_PXE_URL || "http://localhost:8080";

  const secretKeyStr = process.env.OPERATOR_SECRET_KEY;
  const signingKeyStr = process.env.OPERATOR_SIGNING_KEY;
  const saltStr = process.env.OPERATOR_SALT;

  if (!secretKeyStr) throw new Error("OPERATOR_SECRET_KEY is not set");
  if (!signingKeyStr) throw new Error("OPERATOR_SIGNING_KEY is not set");
  if (!saltStr) throw new Error("OPERATOR_SALT is not set");

  const node = createAztecNodeClient(pxeUrl);
  await waitForNode(node);

  const wallet = await TestWallet.create(node);
  const initialAccounts = await registerInitialLocalNetworkAccountsInWallet(wallet);
  const feePayerAddress = initialAccounts[0];

  const secretKey = Fr.fromString(secretKeyStr);
  const signingKey = Fq.fromString(signingKeyStr);
  const salt = Fr.fromString(saltStr);

  const accountManager = await wallet.createSchnorrAccount(secretKey, salt, signingKey);
  const address = accountManager.address;

  const client = new CardOperatorClient({ wallet, from: address, signingKey, node });

  console.log(`Operator initialized: ${address.toString()}`);
  console.log(`Fee payer: ${feePayerAddress.toString()}`);

  return { node, wallet, address, feePayerAddress, client };
}
