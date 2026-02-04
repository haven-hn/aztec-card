// V3 Migration: This script needs updating for V3 API changes
// createPXEClient/waitForPXE removed - use createAztecNodeClient/waitForNode
// getInitialTestAccountsWallets removed - use getInitialTestAccountsData + Wallet adapter
import { createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { getInitialTestAccountsData } from "@aztec/accounts/testing";

import { TokenContract } from "../artifacts/Token";

/**
 * V3 Migration Status: NOT COMPLETE
 *
 * This script requires:
 * 1. Proper Wallet implementation that combines PXE + Account
 * 2. Updated TokenContract.deployWithOpts API
 * 3. getInitialTestAccountsData returns InitialAccountData[], not wallets
 */
const main = async () => {
    const { PXE_URL = 'http://localhost:8080' } = process.env;

    // V3: Use AztecNode client instead of PXE client
    const node = createAztecNodeClient(PXE_URL);
    await waitForNode(node);

    // V3 Migration TODO: Need proper wallet creation
    // getInitialTestAccountsData() returns account data, not wallets
    const accountsData = await getInitialTestAccountsData();
    console.log("V3 Migration: This script needs a proper Wallet implementation");
    console.log("Account data available:", accountsData.length, "accounts");

    // TODO: Implement proper deployment once Wallet architecture is resolved
    // The old API was:
    // const [ownerWallet] = await getInitialTestAccountsWallets(pxe);
    // const ownerAddress = ownerWallet.getAddress();
    // const {status, contract} = await TokenContract.deployWithOpts({...}).send().wait();

    process.exit(1); // Exit until migration is complete
}

main();
