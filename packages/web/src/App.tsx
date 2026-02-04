import { WalletProvider, useWallet } from "./context/WalletContext";
import { WalletConnect } from "./components/WalletConnect";
import { AccountChooser } from "./components/AccountChooser";
import { CardList } from "./components/CardList";
import { TransactionStatus } from "./components/TransactionStatus";
import {createAztecNodeClient} from "@aztec/aztec.js/node";
import {EmbeddedWallet} from "./lib/wallet/embeddedWallet.ts";

const NODE_URL = import.meta.env.VITE_PXE_URL || "http://localhost:8080";
const TOKEN_ADDRESS = import.meta.env.VITE_TOKEN_ADDRESS;

const connectWallet = async () => {
  const wallet = await EmbeddedWallet.create(NODE_URL);
  const node = createAztecNodeClient(NODE_URL);

}

const registerContract = async () => {

}

function AppContent() {
  const { step } = useWallet();

  return (
    <>
      {step === "connect" && <WalletConnect />}
      {step === "choose-account" && <AccountChooser />}
      {step === "dashboard" && <CardList />}
      <TransactionStatus />
    </>
  );
}

function App() {
  return (
    <WalletProvider>
      <AppContent />
    </WalletProvider>
  );
}

export default App;
