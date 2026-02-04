# @aztec-card/sdk

SDK for Aztec Card escrow operations. Provides easy-to-use clients for both card users (holders) and operators (merchants/issuers).

## Installation

```bash
bun add @aztec-card/sdk
```

## Quick Start

### For Card Users (Card Holders)

```typescript
import { CardUserClient, generateSchnorrKeyPair, createWalletContext } from "@aztec-card/sdk";
import { createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { TestWallet, registerInitialLocalNetworkAccountsInWallet } from "@aztec/test-wallet/server";

// Setup
const node = createAztecNodeClient("http://localhost:8080");
await waitForNode(node);

const wallet = await TestWallet.create(node);
const [userAddress, operatorAddress] = await registerInitialLocalNetworkAccountsInWallet(wallet);

// Create user client
const userClient = new CardUserClient({
  wallet,
  address: userAddress,
  pxe: (wallet as any).pxe,
});

// Generate operator's signing keys
const { privateKey: signingKey, publicKey: schnorrPubkey } = await generateSchnorrKeyPair();

// Create a new card
const { contract, secretKey, partialAddress } = await userClient.createCard({
  tokenAddress: usdcAddress,
  operatorAddress,
  operatorSchnorrPubkey: schnorrPubkey,
  initialSpendLimit: 1000n * 10n ** 6n, // 1000 USDC
});

// Deposit tokens
await userClient.deposit(contract.address, 500n * 10n ** 6n);

// Check balance
const balance = await userClient.getCardBalance(contract.address);
```

### For Operators (Merchants/Issuers)

```typescript
import { CardOperatorClient, createWalletContext } from "@aztec-card/sdk";

// Create operator client
const operatorClient = new CardOperatorClient({
  wallet: operatorWallet,
  address: operatorAddress,
  pxe: (operatorWallet as any).pxe,
});

// Option 1: Issue a card for a user
const { result, exportData, schnorrPubkey } = await operatorClient.issueCard(
  usdcAddress,
  1000n * 10n ** 6n // spend limit
);

// Share exportData with user so they can import the card
console.log("Share this with user:", JSON.stringify(exportData));

// Option 2: Import a card shared by user
await operatorClient.importCard(userExportedData, node);

// Spend from the card
const spendResult = await operatorClient.spend(
  cardAddress,
  50n * 10n ** 6n, // amount
  node
);
```

## Multi-PXE Support

The SDK supports scenarios where users and operators run separate PXE instances.

### Sharing Cards Between PXEs

```typescript
import {
  shareCardBetweenPxes,
  importCardFromExport,
  createExportData,
  serializeExportData,
  parseExportData,
} from "@aztec-card/sdk";

// User creates card, exports data
const exportData = userClient.exportCard(cardAddress);

// Serialize for transmission (e.g., via API)
const jsonData = serializeExportData(exportData);

// Operator receives and imports
const parsed = parseExportData(jsonData);
await importCardFromExport(operatorPxe, node, parsed);
```

## API Reference

### CardUserClient

Client for card holders.

| Method | Description |
|--------|-------------|
| `createCard(config)` | Create a new card (escrow contract) |
| `importCard(data, node)` | Import a card created by operator |
| `exportCard(address)` | Export card data for sharing |
| `deposit(address, amount)` | Deposit tokens into a card |
| `withdraw(address, amount, signingKey)` | Withdraw tokens using signature |
| `changeSpendLimit(address, newLimit, signingKey)` | Change spend limit using signature |
| `getCardBalance(address)` | Get card's token balance |
| `getSpendLimit(address)` | Get current spend limit |

### CardOperatorClient

Client for operators (merchants/issuers).

| Method | Description |
|--------|-------------|
| `issueCard(tokenAddress, spendLimit)` | Issue a new card for user |
| `importCard(data, node)` | Import a card shared by user |
| `exportCard(address)` | Export card data for sharing |
| `spend(address, amount, node)` | Spend from a card |
| `spendWithEpoch(address, amount, epoch)` | Spend with explicit epoch |
| `getCardBalance(address)` | Get card's token balance |
| `getSpendLimit(address)` | Get current spend limit |

### Helpers

| Function | Description |
|----------|-------------|
| `generateSchnorrKeyPair()` | Generate signing key pair |
| `getPxeFromWallet(wallet)` | Extract PXE from wallet |
| `createWalletContext(wallet, address, node)` | Create context for SDK clients |
| `registerCardOnPxe(pxe, node, ...)` | Register card on a PXE |
| `importCardFromExport(pxe, node, data)` | Import card from exported data |
| `shareCardBetweenPxes(...)` | Share card between two PXEs |

## Card Creation Patterns

### 1. User Creates (Self-Custody)

User creates and owns the card, shares access with operator.

```typescript
// User side
const result = await userClient.createCard(config);
const exportData = userClient.exportCard(result.contract.address);
// Send exportData to operator

// Operator side
await operatorClient.importCard(exportData, node);
await operatorClient.spend(cardAddress, amount, node);
```

### 2. Operator Issues (Card Issuer Model)

Operator creates card, shares with user (like real-world card issuers).

```typescript
// Operator side
const { result, exportData } = await operatorClient.issueCard(tokenAddress, spendLimit);
// Send exportData to user

// User side
await userClient.importCard(exportData, node);
await userClient.deposit(cardAddress, amount);
```

## Types

```typescript
interface CardConfig {
  tokenAddress: AztecAddress;
  operatorAddress: AztecAddress;
  operatorSchnorrPubkey: { x: bigint; y: bigint };
  initialSpendLimit: bigint;
}

interface ExportableCardData {
  address: string;
  secretKey: string;
  partialAddress: string;
  tokenAddress: string;
  operatorAddress: string;
}
```
