import { useWallet } from "../context/WalletContext";
import { TaskLog } from "./TaskLog";

export function TransactionStatus() {
  const { tx, txSteps, step } = useWallet();

  // Don't show on connect screen (WalletConnect has its own TaskLog)
  if (step === "connect") return null;
  if (tx.status === "idle") return null;
  if (txSteps.length === 0) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-6 animate-fade-in">
      <div className="max-w-md mx-auto bg-surface border border-border p-4">
        <TaskLog steps={txSteps} size="compact" />
      </div>
    </div>
  );
}
