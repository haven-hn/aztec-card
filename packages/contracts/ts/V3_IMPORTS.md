# Aztec.js V3 Import Reference

This document tracks the correct V3 import paths discovered during migration.

## Verified V3 Import Mappings

| Export | V3 Import Path | Status |
|--------|----------------|--------|
| `AztecAddress`, `CompleteAddress`, `EthAddress` | `@aztec/aztec.js/addresses` | Verified |
| `Fr`, `Fq`, `Point` | `@aztec/aztec.js/fields` | Verified |
| `Wallet` (type) | `@aztec/aztec.js/wallet` | Verified |
| `AccountManager` | `@aztec/aztec.js/wallet` | Verified |
| `PXE` (class) | `@aztec/pxe/client/bundle` | Verified (from contract.ts) |
| `Schnorr` | `@aztec/foundation/crypto/schnorr` | Verified |
| `L1FeeJuicePortalManager`, `L2AmountClaim` | `@aztec/aztec.js/ethereum` | Verified |
| `SponsoredFeePaymentMethod` | `@aztec/aztec.js/fee` | Verified |
| `FeeJuicePaymentMethodWithClaim` | `@aztec/aztec.js/fee` | Verified |
| `createLogger` | `@aztec/aztec.js/log` | Verified |
| `Contract`, `DeployMethod` | `@aztec/aztec.js/contracts` | Verified (from contract.ts) |
| `PublicKeys` | `@aztec/aztec.js/keys` | Verified |
| `TestWallet`, `registerInitialLocalNetworkAccountsInWallet` | `@aztec/test-wallet/server` | Verified |
| `createAztecNodeClient`, `waitForNode`, `AztecNode` | `@aztec/aztec.js/node` | Verified |

## V3 Testing Pattern (SOLVED)

The V3 test pattern uses `TestWallet` from `@aztec/test-wallet/server`:

```typescript
import { createAztecNodeClient, waitForNode, type AztecNode } from "@aztec/aztec.js/node";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { TestWallet, registerInitialLocalNetworkAccountsInWallet } from "@aztec/test-wallet/server";

const PXE_URL = "http://localhost:8080";

// 1. Create node client and wait for it
const node = createAztecNodeClient(PXE_URL);
await waitForNode(node);

// 2. Create TestWallet - implements Wallet interface
const wallet = await TestWallet.create(node);

// 3. Register pre-funded accounts from local network (returns AztecAddress[])
const [alice, bob, charlie] = await registerInitialLocalNetworkAccountsInWallet(wallet);

// 4. Deploy contracts using wallet
const token = await TokenContract.deploy(wallet, alice, "Token", "TKN", 18)
  .send({ from: alice })
  .deployed();

// 5. Use { from: address } for all operations
await token.methods.mint(alice, 100).send({ from: alice }).wait();
await token.methods.balance_of(alice).simulate({ from: alice });
```

### Key Points:
- `TestWallet` implements the `Wallet` interface
- `registerInitialLocalNetworkAccountsInWallet()` returns `AztecAddress[]` directly
- All `send()` and `simulate()` calls require `{ from: address }`
- Access PXE via `(wallet as any).pxe` (protected property)

### Multi-PXE Pattern:
For tests requiring isolated private state, create separate TestWallet instances:

```typescript
const userWallet = await TestWallet.create(node);
const operatorWallet = await TestWallet.create(node);

// Register accounts on both wallets
const userAccounts = await registerInitialLocalNetworkAccountsInWallet(userWallet);
const operatorAccounts = await registerInitialLocalNetworkAccountsInWallet(operatorWallet);

// Register contracts across wallets using node.getContract()
const contractInstance = await node.getContract(contract.address);
await (operatorWallet as any).pxe.registerContract({
    instance: contractInstance,
    artifact: contract.artifact
});
```

## APIs That Changed/Removed

| Old Export | New Location/Replacement | Notes |
|------------|-------------------------|-------|
| `createPXEClient` | `createAztecNodeClient` from `@aztec/aztec.js/node` | Returns AztecNode |
| `waitForPXE` | `waitForNode` from `@aztec/aztec.js/node` | API changed |
| `CheatCodes` | `EthCheatCodes` + `RollupCheatCodes` from `@aztec/ethereum/test` | API changed |
| `AccountWallet` | Use `TestWallet` from `@aztec/test-wallet/server` | For tests |
| `AccountWalletWithSecretKey` | `AccountWithSecretKey` from `@aztec/aztec.js/account` | Renamed |
| `getInitialTestAccountsManagers` | `registerInitialLocalNetworkAccountsInWallet` from `@aztec/test-wallet/server` | New API |
| `getInitialTestAccountsWallets` | `registerInitialLocalNetworkAccountsInWallet` from `@aztec/test-wallet/server` | New API |
| `getContractInstanceFromDeployParams` | `getContractInstanceFromInstantiationParams` from `@aztec/stdlib/contract` | Renamed |
| `GrumpkinScalar` | Use `Fq` from `@aztec/aztec.js/fields` | Alias removed |

## Package Subpath Exports (from package.json)

```
@aztec/aztec.js exports:
  ./abi
  ./account
  ./addresses
  ./authorization
  ./block
  ./contracts
  ./crypto
  ./deployment
  ./ethereum
  ./events
  ./fee
  ./fee/testing
  ./fields
  ./keys
  ./log
  ./messaging
  ./node
  ./note
  ./protocol
  ./trees
  ./tx
  ./utils
  ./wallet
```

## Migration Notes

### File: utils.ts
- Status: COMPLETED
- Changes made:
  - `AztecAddress` → `@aztec/aztec.js/addresses`
  - `Fr`, `Fq` → `@aztec/aztec.js/fields`
  - `createPXEClient`, `waitForPXE`, `PXE` → `createAztecNodeClient`, `waitForNode`, `AztecNode` from `@aztec/aztec.js/node`
  - `Schnorr` → `@aztec/foundation/crypto/schnorr`
  - `CheatCodes` → Split into `EthCheatCodes` + `RollupCheatCodes` from `@aztec/ethereum/test`
  - Added `TestDateProvider` from `@aztec/foundation/timer` (required for CheatCodes)
- API changes:
  - `createPXE()` now returns `AztecNode` instead of `PXE`
  - `createCheatCodes(pxe)` now takes `AztecNode` and returns composite `CheatCodes` type
  - `isTestnet(pxe)` → `isTestnet(node)`
  - `computeEpoch(pxe)` → `computeEpoch(node)`
- New verified imports:
  - `TestDateProvider` → `@aztec/foundation/timer`
  - `EthCheatCodes`, `RollupCheatCodes` → `@aztec/ethereum/test`
  - `AztecNode`, `createAztecNodeClient`, `waitForNode` → `@aztec/aztec.js/node`
  - `poseidon2Hash` → `@aztec/foundation/crypto/poseidon` (NOT `@aztec/foundation/crypto`)

### File: fees.ts
- Status: COMPLETED
- Import changes:
  - `AztecAddress` → `@aztec/aztec.js/addresses`
  - `Fr` → `@aztec/aztec.js/fields`
  - `Wallet`, `AccountManager` → `@aztec/aztec.js/wallet`
  - `AccountWithSecretKey` → `@aztec/aztec.js/account` (replaces AccountWalletWithSecretKey)
  - `L1FeeJuicePortalManager`, `L2AmountClaim` → `@aztec/aztec.js/ethereum`
  - `SponsoredFeePaymentMethod` → `@aztec/aztec.js/fee`
  - `createLogger` → `@aztec/aztec.js/log`
  - `ContractInstanceWithAddress`, `getContractInstanceFromInstantiationParams` → `@aztec/stdlib/contract`
  - `PXE` → `@aztec/pxe/client/bundle`
  - `AztecNode` → `@aztec/aztec.js/node`
  - `createEthereumChain` → `@aztec/ethereum/chain`
  - `createExtendedL1Client` → `@aztec/ethereum/client`
  - `GrumpkinScalar` → `@aztec/foundation/curves/grumpkin`
  - `SchnorrAccountContract` → `@aztec/accounts/schnorr` (replaces getSchnorrAccount)
- API changes:
  - `getContractInstanceFromDeployParams` → `getContractInstanceFromInstantiationParams`
  - `getSchnorrAccount(pxe, ...)` → `AccountManager.create(wallet, ...) + SchnorrAccountContract`
  - `AccountWalletWithSecretKey` → `AccountWithSecretKey`
  - `PXE` methods like `getNodeInfo`, `getCurrentBaseFees`, `getPublicStorageAt` moved to `AztecNode`
  - Functions changed from `PXE` to `AztecNode` parameters
  - `Wallet` no longer has `getAddress()` - address must be passed explicitly
  - `setupAccountWithFeeClaim` now takes `Wallet` + `feeJuicePortalManager` (changed from PXE)
  - `setupSponsoredFPC` now requires explicit `deployerAddress` parameter
  - `UserFeeOptions` removed - defined as local type
  - `DeployOptions.send()` now requires `from` and `fee` fields

### File: contract.ts
- Status: COMPLETED (compiles successfully)
- Changes made:
  - `createAuthWit` signature changed: use `{ caller, call: FunctionCall }` not `{ caller, action }`
  - Use `ContractFunctionInteraction.getFunctionCall()` to convert to `FunctionCall`
  - `simulate()` now requires `{ from: AztecAddress }` options argument
  - Function signatures updated to add explicit address parameters (V3: Wallet doesn't have `getAddress()`)
    - `deployTokenContractWithMinter` → added `deployerAddress` parameter
    - `depositToEscrow` → added `callerAddress` parameter
    - `getTokenContract` → added `callerAddress` parameter
    - `getEscrowContract` → added `callerAddress` parameter

### File: e2e.test.ts
- Status: COMPLETED (compiles and ready to run)
- Uses V3 TestWallet pattern:
  - `TestWallet` from `@aztec/test-wallet/server`
  - `registerInitialLocalNetworkAccountsInWallet` for account setup
  - `{ from: address }` for all send/simulate operations
- Import changes:
  - `Fr`, `Fq` → `@aztec/aztec.js/fields`
  - `createAztecNodeClient`, `waitForNode`, `AztecNode` → `@aztec/aztec.js/node`
  - `AztecAddress` → `@aztec/aztec.js/addresses`
  - `L1FeeJuicePortalManager` → `@aztec/aztec.js/ethereum`
  - `Schnorr` → `@aztec/foundation/crypto/schnorr`
  - `TestWallet`, `registerInitialLocalNetworkAccountsInWallet` → `@aztec/test-wallet/server`

### File: multipxe.test.ts
- Status: COMPLETED (compiles and ready to run)
- Uses multi-wallet pattern for PXE isolation
- Each user gets their own `TestWallet` instance
- Cross-wallet contract registration via `node.getContract()`

### File: scripts/deploy_token.ts
- Status: COMPILES (placeholder - exits with error)
- Import changes completed:
  - `createPXEClient`, `waitForPXE` → `createAztecNodeClient`, `waitForNode` from `@aztec/aztec.js/node`
  - `getInitialTestAccountsWallets` → `getInitialTestAccountsData` from `@aztec/accounts/testing`
- Needs proper wallet setup to function

## V3 API Changes Summary

### simulate() Method
In V3, `simulate()` requires an options object with a `from` address:
```typescript
// V2
await contract.methods.myMethod().simulate();

// V3
await contract.methods.myMethod().simulate({ from: callerAddress });
```

### send() Method
In V3, `send()` requires an options object with a `from` address:
```typescript
// V2
await contract.methods.myMethod().send().wait();

// V3
await contract.methods.myMethod().send({ from: callerAddress }).wait();
```

### createAuthWit() Method
In V3, `Wallet.createAuthWit` signature accepts `CallIntent` (not `ContractFunctionInteractionCallIntent`):
```typescript
// V2 (using action directly)
const authwit = await wallet.createAuthWit({
    caller: escrow.address,
    action: token.methods.transfer(...),
});

// V3 (convert to FunctionCall first)
const call = await token.methods.transfer(...).getFunctionCall();
const authwit = await wallet.createAuthWit(fromAddress, {
    caller: escrow.address,
    call: call,  // Use 'call' not 'action'
});
```

### Wallet.getAddress() Removed
In V3, `Wallet` interface doesn't have `getAddress()`. Pass addresses explicitly:
```typescript
// V2
const address = wallet.getAddress();

// V3
// Address must be passed as a parameter to functions
// Use registerInitialLocalNetworkAccountsInWallet() which returns AztecAddress[]
```

## Required Dependencies

Add to `package.json`:
```json
{
  "devDependencies": {
    "@aztec/test-wallet": "catalog:"
  }
}
```

Add to root `package.json` catalog:
```json
{
  "catalog": {
    "@aztec/test-wallet": "3.0.0-devnet.20251212"
  }
}
```
