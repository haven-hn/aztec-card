import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { CardUserClient, HttpSignatureProvider } from "@aztec-card/sdk";
import { TokenContract } from "@aztec-card/contracts";
import type { AztecAddress } from "@aztec/aztec.js/addresses";
import { createAztecNodeClient, type AztecNode } from "@aztec/aztec.js/node";
import { getInitialTestAccountsData } from "@aztec/accounts/testing/lazy";
import type { EmbeddedWallet } from "../lib/wallet/embeddedWallet";

const NODE_URL = import.meta.env.VITE_PXE_URL || "http://localhost:8080";
const TOKEN_ADDRESS = import.meta.env.VITE_TOKEN_ADDRESS;
const OPERATOR_URL = import.meta.env.VITE_OPERATOR_URL || "http://localhost:3000";

export interface CardView {
  address: string;
  balance: bigint;
  spendLimit: bigint;
  tokenAddress: string;
}

type TxStatus = "idle" | "pending" | "confirmed" | "error";

export interface TaskStep {
  message: string;
  status: "done" | "active" | "error";
  timestamp: number;
}

export interface TxState {
  status: TxStatus;
  message: string;
  txHash?: string;
}

interface WalletState {
  wallet: EmbeddedWallet | null;
  node: AztecNode | null;
  address: AztecAddress | null;
  accounts: { alias: string; address: AztecAddress }[];
  client: CardUserClient | null;
  tokenAddress: AztecAddress | null;
  tokenBalance: bigint;
  cards: CardView[];
  tx: TxState;
  txSteps: TaskStep[];
  connecting: boolean;
  existingAccounts: { address: AztecAddress; alias: string }[];
  step: "connect" | "choose-account" | "dashboard";
}

interface WalletActions {
  connect: () => Promise<void>;
  selectAccount: (address: AztecAddress) => Promise<void>;
  createNewAccount: () => Promise<void>;
  createCard: (spendLimit: bigint) => Promise<void>;
  deposit: (cardAddress: string, amount: bigint) => Promise<void>;
  refreshBalance: () => Promise<void>;
  refreshCards: () => Promise<void>;
  setStep: (step: WalletState["step"]) => void;
  clearSteps: () => void;
}

const WalletContext = createContext<(WalletState & WalletActions) | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WalletState>({
    wallet: null,
    node: null,
    address: null,
    accounts: [],
    client: null,
    tokenAddress: null,
    tokenBalance: 0n,
    cards: [],
    tx: { status: "idle", message: "" },
    txSteps: [],
    connecting: false,
    existingAccounts: [],
    step: "connect",
  });

  const setTx = useCallback((tx: TxState) => {
    setState((s) => {
      const now = Date.now();
      let nextSteps = [...s.txSteps];

      if (tx.status === "pending") {
        nextSteps = nextSteps.map((step) =>
          step.status === "active" ? { ...step, status: "done" as const } : step
        );
        nextSteps.push({ message: tx.message, status: "active", timestamp: now });
      } else if (tx.status === "confirmed") {
        nextSteps = nextSteps.map((step) =>
          step.status === "active" ? { ...step, status: "done" as const } : step
        );
      } else if (tx.status === "error") {
        nextSteps = nextSteps.map((step) =>
          step.status === "active" ? { ...step, status: "error" as const, message: tx.message } : step
        );
      } else if (tx.status === "idle") {
        nextSteps = [];
      }

      return { ...s, tx, txSteps: nextSteps };
    });
  }, []);

  const connect = useCallback(async () => {
    setState((s) => ({ ...s, connecting: true, txSteps: [] }));
    setTx({ status: "pending", message: "Creating wallet in browser..." });
    try {
      // Dynamic import to avoid loading WASM at module level
      const { EmbeddedWallet } = await import("../lib/wallet/embeddedWallet");

      // EmbeddedWallet.create encapsulates PXE + WalletDB — single call
      const wallet = await EmbeddedWallet.create(NODE_URL);
      const node = createAztecNodeClient(NODE_URL);

      // Register token contract on the wallet
      let tokenAddress: AztecAddress | null = null;
      if (TOKEN_ADDRESS) {
        const { AztecAddress: Addr } = await import("@aztec/aztec.js/addresses");
        tokenAddress = Addr.fromString(TOKEN_ADDRESS);
        setTx({ status: "pending", message: "Registering token contract..." });
        const tokenMeta = await wallet.getContractMetadata(tokenAddress);
        if (tokenMeta.contractInstance) {
          const { TokenContractArtifact } = await import("@aztec-card/contracts");
          await wallet.registerContract(tokenMeta.contractInstance, TokenContractArtifact);
        }
      }

      // Check for existing accounts (EmbeddedWallet handles WalletDB + test accounts)
      setTx({ status: "pending", message: "Checking for existing accounts..." });
      const existingAccounts = await wallet.getAccounts();

      if (existingAccounts.length > 1) {
        const existing = existingAccounts.map(({ item, alias }, i) => ({
          address: item,
          alias: alias?.replace(/^accounts:/, '') || `account-${i}`,
        }));

        setState((s) => ({
          ...s,
          wallet,
          node,
          tokenAddress,
          existingAccounts: existing,
          connecting: false,
          step: "choose-account",
        }));
        setTx({ status: "confirmed", message: "Existing accounts found" });
        return;
      }

      // Single or no account — use the first one
      const firstAccount = existingAccounts[0];
      const address = firstAccount.item;
      const signatureProvider = new HttpSignatureProvider(OPERATOR_URL);
      const client = new CardUserClient({ wallet, from: address, signatureProvider });

      setState((s) => ({
        ...s,
        wallet,
        node,
        address,
        accounts: [{ alias: firstAccount.alias?.replace(/^accounts:/, '') || 'test0', address }],
        client,
        tokenAddress,
        connecting: false,
        step: "dashboard",
      }));
      setTx({ status: "confirmed", message: "Wallet connected" });

      // Background mint
      if (tokenAddress) {
        const MINT_AMOUNT = 1000n * 1_000_000n;
        const token = await TokenContract.at(tokenAddress, wallet);
        token.methods
          .mint_to_private(address, MINT_AMOUNT)
          .send({ from: address })
          .wait()
          .then(async () => {
            const bal = (await token.methods
              .balance_of_private(address)
              .simulate({ from: address })) as bigint;
            setState((s) => ({ ...s, tokenBalance: bal }));
          })
          .catch((e: any) => console.error("Background mint failed:", e));
      }
    } catch (e: any) {
      setState((s) => ({ ...s, connecting: false }));
      setTx({ status: "error", message: e.message ?? "Connection failed" });
    }
  }, [setTx]);

  const selectAccount = useCallback(
    async (existingAddress: AztecAddress) => {
      if (!state.wallet || !state.node) return;
      setState((s) => ({ ...s, connecting: true, txSteps: [] }));
      setTx({ status: "pending", message: "Loading account..." });
      try {
        const address = existingAddress;
        const signatureProvider = new HttpSignatureProvider(OPERATOR_URL);
        const client = new CardUserClient({ wallet: state.wallet, from: address, signatureProvider });

        let tokenBalance = 0n;
        if (state.tokenAddress) {
          const token = await TokenContract.at(state.tokenAddress, state.wallet);
          tokenBalance = (await token.methods
            .balance_of_private(address)
            .simulate({ from: address })) as bigint;
        }

        setState((s) => ({
          ...s,
          address,
          accounts: [{ alias: "selected", address }],
          client,
          tokenBalance,
          connecting: false,
          step: "dashboard",
        }));
        setTx({ status: "confirmed", message: "Account loaded" });
      } catch (e: any) {
        setState((s) => ({ ...s, connecting: false }));
        setTx({ status: "error", message: e.message ?? "Failed to load account" });
      }
    },
    [state.wallet, state.node, state.tokenAddress, setTx]
  );

  const createNewAccount = useCallback(async () => {
    if (!state.wallet || !state.node) return;
    setState((s) => ({ ...s, connecting: true, txSteps: [] }));
    setTx({ status: "pending", message: "Creating new account..." });
    try {
      const testAccounts = await getInitialTestAccountsData();
      const account = testAccounts[0];

      // Use EmbeddedWallet's account creation (persists to WalletDB)
      await state.wallet.createAndStoreAccount(
        'test0', 'schnorr', account.secret, account.salt, account.signingKey.toBuffer()
      );

      const accounts = await state.wallet.getAccounts();
      const first = accounts[0];
      const address = first.item;
      const signatureProvider = new HttpSignatureProvider(OPERATOR_URL);
      const client = new CardUserClient({ wallet: state.wallet, from: address, signatureProvider });

      setState((s) => ({
        ...s,
        address,
        accounts: [{ alias: "test0", address }],
        client,
        connecting: false,
        step: "dashboard",
      }));
      setTx({ status: "confirmed", message: "Account created" });
    } catch (e: any) {
      setState((s) => ({ ...s, connecting: false }));
      setTx({ status: "error", message: e.message ?? "Account creation failed" });
    }
  }, [state.wallet, state.node, setTx]);

  const createCard = useCallback(
    async (spendLimit: bigint) => {
      if (!state.client || !state.tokenAddress || !state.node || !state.wallet)
        return;
      setState((s) => ({ ...s, txSteps: [] }));
      setTx({ status: "pending", message: "Requesting card from server..." });
      try {
        const { issueCard } = await import("../lib/api");

        const { exportData } = await issueCard(
          state.tokenAddress.toString(),
          spendLimit.toString()
        );

        setTx({ status: "pending", message: "Importing card to wallet..." });
        const contract = await state.client.importEscrow(exportData);

        const cardAddr = contract.address.toString();
        setState((s) => ({
          ...s,
          cards: [
            ...s.cards,
            {
              address: cardAddr,
              balance: 0n,
              spendLimit: spendLimit,
              tokenAddress: state.tokenAddress!.toString(),
            },
          ],
          step: "dashboard",
        }));
        setTx({ status: "confirmed", message: "Card created", txHash: cardAddr });
      } catch (e: any) {
        setTx({ status: "error", message: e.message ?? "Card creation failed" });
      }
    },
    [state.client, state.tokenAddress, state.node, state.wallet, setTx]
  );

  const deposit = useCallback(
    async (cardAddress: string, amount: bigint) => {
      if (!state.client || !state.address || !state.wallet) return;
      setState((s) => ({ ...s, txSteps: [] }));
      setTx({ status: "pending", message: "Depositing tokens..." });
      try {
        const { AztecAddress } = await import("@aztec/aztec.js/addresses");
        const addr = AztecAddress.fromString(cardAddress);
        const txHash = await state.client.deposit(addr, state.tokenAddress!, amount);
        const newBal = await state.client.getEscrowBalance(addr, state.tokenAddress!);
        setState((s) => ({
          ...s,
          cards: s.cards.map((c) =>
            c.address === cardAddress ? { ...c, balance: newBal } : c
          ),
        }));
        if (state.tokenAddress) {
          const token = await TokenContract.at(state.tokenAddress, state.wallet);
          const bal = (await token.methods
            .balance_of_private(state.address)
            .simulate({ from: state.address })) as bigint;
          setState((s) => ({ ...s, tokenBalance: bal }));
        }
        setTx({
          status: "confirmed",
          message: `Deposited ${formatUSDC(amount)}`,
          txHash: txHash.toString(),
        });
      } catch (e: any) {
        setTx({ status: "error", message: e.message ?? "Deposit failed" });
      }
    },
    [state.client, state.address, state.wallet, state.tokenAddress, setTx]
  );

  const refreshBalance = useCallback(async () => {
    if (!state.wallet || !state.address || !state.tokenAddress) return;
    try {
      const token = await TokenContract.at(state.tokenAddress, state.wallet);
      const bal = (await token.methods
        .balance_of_private(state.address)
        .simulate({ from: state.address })) as bigint;
      setState((s) => ({ ...s, tokenBalance: bal }));
    } catch {}
  }, [state.wallet, state.address, state.tokenAddress]);

  const refreshCards = useCallback(async () => {
    if (!state.client || state.cards.length === 0) return;
    try {
      const { AztecAddress } = await import("@aztec/aztec.js/addresses");
      const updated: CardView[] = [];
      for (const card of state.cards) {
        const escrowAddr = AztecAddress.fromString(card.address);
        const tokenAddr = AztecAddress.fromString(card.tokenAddress);
        const bal = await state.client.getEscrowBalance(escrowAddr, tokenAddr);
        const limit = await state.client.getSpendLimit(escrowAddr);
        updated.push({
          address: card.address,
          balance: bal,
          spendLimit: limit,
          tokenAddress: card.tokenAddress,
        });
      }
      setState((s) => ({ ...s, cards: updated }));
    } catch {}
  }, [state.client, state.cards]);

  const setStep = useCallback((step: WalletState["step"]) => {
    setState((s) => ({ ...s, step }));
  }, []);

  const clearSteps = useCallback(() => {
    setState((s) => ({ ...s, txSteps: [] }));
  }, []);

  return (
    <WalletContext.Provider
      value={{
        ...state,
        connect,
        selectAccount,
        createNewAccount,
        createCard,
        deposit,
        refreshBalance,
        refreshCards,
        setStep,
        clearSteps,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used within WalletProvider");
  return ctx;
}

export function formatUSDC(amount: bigint): string {
  const whole = amount / 1_000_000n;
  const frac = amount % 1_000_000n;
  if (frac === 0n) return `$${whole.toLocaleString()}`;
  return `$${whole}.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
}

export function parseUSDC(str: string): bigint {
  const cleaned = str.replace(/[$,]/g, "");
  const parts = cleaned.split(".");
  const whole = BigInt(parts[0] || "0") * 1_000_000n;
  if (!parts[1]) return whole;
  const frac = parts[1].padEnd(6, "0").slice(0, 6);
  return whole + BigInt(frac);
}
