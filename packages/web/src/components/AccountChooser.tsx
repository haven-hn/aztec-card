import { useWallet } from "../context/WalletContext";

export function AccountChooser() {
  const { existingAccounts, selectAccount, createNewAccount, connecting } =
    useWallet();

  return (
    <div className="grid-bg min-h-screen flex items-center justify-center p-12">
      <div className="w-full max-w-2xl">
      <div className="animate-enter">
        <h1 className="text-[64px] font-black uppercase leading-[0.85] tracking-tight">
          SELECT
          <br />
          ACCOUNT
        </h1>
      </div>

      <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-2xl">
        {existingAccounts.map((acc, i) => (
          <button
            key={acc.address.toString()}
            onClick={() => selectAccount(acc.address)}
            disabled={connecting}
            className="flex flex-col items-start justify-between p-6 border border-border text-left hover:border-accent hover:bg-accent hover:bg-opacity-5 transition-all duration-150 disabled:opacity-30 animate-enter rounded-lg"
            style={{ animationDelay: `${(i + 1) * 50}ms` }}
          >
            <span className="font-mono text-xl font-bold text-accent mb-4">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div className="flex flex-col gap-2 flex-1">
              <span className="font-mono text-xs uppercase tracking-widest text-text-secondary">
                {acc.alias}
              </span>
              <span className="font-mono text-xs text-text break-all">
                {acc.address.toString().slice(0, 24)}...
              </span>
            </div>
          </button>
        ))}

        <div className="mt-8 animate-enter" style={{ animationDelay: `${(existingAccounts.length + 1) * 50}ms` }}>
          <button
            onClick={createNewAccount}
            disabled={connecting}
            className="border border-border text-text-secondary font-mono text-base uppercase tracking-widest px-8 py-4 hover:border-accent hover:text-accent transition-colors duration-150 disabled:opacity-30"
          >
            New Account
          </button>
        </div>

        {connecting && (
          <div className="mt-6 font-mono text-base text-text-secondary animate-fade-in">
            <span className="text-accent">&gt;</span> Loading account
            <span className="blink">█</span>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
