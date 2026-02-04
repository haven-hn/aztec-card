import { useEffect, useRef } from "react";
import { useWallet } from "../context/WalletContext";
import { TaskLog } from "./TaskLog";

export function WalletConnect() {
  const { connect, txSteps } = useWallet();
  const started = useRef(false);

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      connect();
    }
  }, [connect]);

  return (
    <div className="grid-bg min-h-screen flex">
      {/* Left — Display type */}
      <div className="flex-1 flex flex-col justify-end p-12 pb-16 border-r border-border">
        <div className="animate-enter">
          <h1 className="text-[96px] font-black uppercase leading-[0.85] tracking-tight text-text">
            AZTEC
            <br />
            CARD
          </h1>
          <p className="mt-6 font-mono text-sm text-text-secondary tracking-widest uppercase">
            Private escrow cards on Aztec Network
          </p>
        </div>
      </div>

      {/* Right — Task log */}
      <div className="flex-1 flex flex-col items-start justify-center p-12">
        <div className="animate-enter" style={{ animationDelay: "50ms" }}>
          {txSteps.length > 0 ? (
            <TaskLog steps={txSteps} />
          ) : (
            <div className="font-mono text-base text-text-secondary">
              <span className="text-accent">&gt;</span> Initializing...
              <span className="blink ml-1">█</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
