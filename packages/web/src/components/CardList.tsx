import { useState } from "react";
import {
  type CardView,
  useWallet,
  formatUSDC,
  parseUSDC,
} from "../context/WalletContext";

/* ── Single credit card face ─────────────────────────────── */
function CreditCard({
  card,
  index,
  isSelected,
  onSelect,
  style,
}: {
  card: CardView;
  index: number;
  isSelected: boolean;
  onSelect: () => void;
  style?: React.CSSProperties;
}) {
  const { deposit, tx } = useWallet();
  const [amount, setAmount] = useState("");
  const isPending = tx.status === "pending";

  const handleDeposit = async () => {
    const amtBigInt = parseUSDC(amount);
    await deposit(card.address, amtBigInt);
    setAmount("");
  };

  return (
    <div
      className="animate-enter"
      style={{
        ...style,
        transition: "transform 300ms cubic-bezier(.22,1,.36,1), box-shadow 300ms ease",
      }}
    >
      {/* Card face */}
      <button
        onClick={onSelect}
        className={`w-full text-left block select-none ${
          isSelected ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : ""
        }`}
        style={{ aspectRatio: "85.6 / 53.98" }}
      >
        <div className="relative w-full h-full bg-accent text-bg p-6 flex flex-col justify-between overflow-hidden">
          {/* Top row */}
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              {/* Chip */}
              <div className="w-10 h-7 bg-bg/20 border border-bg/30" />
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-bg/60">
                Aztec Card
              </span>
            </div>
            <span className="font-mono text-sm text-bg/40">
              {String(index + 1).padStart(2, "0")}
            </span>
          </div>

          {/* Balance */}
          <div>
            <span className="font-mono text-4xl font-black tracking-tight text-bg block">
              {formatUSDC(card.balance)}
            </span>
            <span className="font-mono text-xs uppercase tracking-[0.2em] text-bg/50 mt-1 block">
              Balance
            </span>
          </div>

          {/* Bottom row */}
          <div className="flex items-end justify-between">
            <span className="font-mono text-sm text-bg/70 tracking-wide">
              {card.address.slice(0, 10)}···{card.address.slice(-6)}
            </span>
            <div className="text-right">
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-bg/50 block">
                Limit
              </span>
              <span className="font-mono text-lg font-bold text-bg">
                {formatUSDC(card.spendLimit)}
              </span>
            </div>
          </div>
        </div>
      </button>

      {/* Deposit panel (below selected card) */}
      {isSelected && (
        <div className="mt-4 animate-fade-in">
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm text-text-ghost">$</span>
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="bg-bg border border-border text-text font-mono text-base px-3 py-2 w-32 focus:border-border-active transition-colors duration-150"
            />
            <button
              onClick={handleDeposit}
              disabled={isPending || !amount}
              className="border border-accent text-accent font-mono text-sm uppercase tracking-widest px-6 py-2 hover:bg-accent hover:text-bg transition-colors duration-150 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {isPending ? "Depositing..." : "Deposit"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Draft card (create form) ────────────────────────────── */
function DraftCard({
  onClose,
}: {
  onClose: () => void;
}) {
  const { createCard, tx } = useWallet();
  const [limit, setLimit] = useState("500");
  const isPending = tx.status === "pending";

  const handleCreate = async () => {
    const limitBigInt = parseUSDC(limit);
    await createCard(limitBigInt);
    if (tx.status !== "error") onClose();
  };

  return (
    <div className="animate-enter">
      <div
        style={{ aspectRatio: "85.6 / 53.98" }}
        className="relative w-full bg-accent text-bg p-6 flex flex-col justify-between overflow-hidden"
      >
        {/* Top row */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-7 bg-bg/20 border border-bg/30" />
            <span className="font-mono text-xs uppercase tracking-[0.2em] text-bg/60">
              New Card
            </span>
          </div>
          <button
            onClick={onClose}
            className="font-mono text-sm text-bg/40 hover:text-bg transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Input area */}
        <div>
          <span className="font-mono text-xs uppercase tracking-[0.2em] text-bg/50 block mb-2">
            Spend Limit
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-3xl font-black text-bg/30">$</span>
            <input
              type="text"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              placeholder="500"
              className="bg-transparent border-b-2 border-bg/30 text-bg font-mono text-4xl font-black w-44 focus:border-bg focus:outline-none transition-colors placeholder:text-bg/20"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-end justify-between">
          <button
            onClick={handleCreate}
            disabled={isPending || !limit}
            className="font-mono text-sm uppercase tracking-widest px-6 py-2 bg-bg text-accent hover:bg-bg/80 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            {isPending ? "Creating..." : "Create"}
          </button>
          <button
            onClick={onClose}
            className="font-mono text-xs uppercase tracking-widest text-bg/40 hover:text-bg transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Ghost card (empty state) ────────────────────────────── */
function GhostCard({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="animate-enter">
      <button
        onClick={onCreate}
        className="w-full text-left group"
        style={{ aspectRatio: "85.6 / 53.98" }}
      >
        <div className="relative w-full h-full border-2 border-dashed border-text-ghost p-6 flex flex-col justify-between hover:border-accent transition-colors duration-150">
          {/* Top row */}
          <div className="flex items-start">
            <div className="w-10 h-7 border border-dashed border-text-ghost group-hover:border-accent transition-colors duration-150" />
          </div>

          {/* Center */}
          <div>
            <span className="font-mono text-3xl font-black uppercase tracking-tight text-text-ghost group-hover:text-accent transition-colors duration-150">
              No Cards
            </span>
          </div>

          {/* Bottom */}
          <div className="flex items-end justify-between">
            <span className="font-mono text-sm uppercase tracking-widest text-text-ghost group-hover:text-accent transition-colors duration-150">
              + Create
            </span>
          </div>
        </div>
      </button>
    </div>
  );
}

/* ── Main card list ──────────────────────────────────────── */
export function CardList() {
  const { cards, tokenBalance } = useWallet();
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const STACK_OFFSET = 20;

  return (
    <div className="grid-bg min-h-screen flex items-center justify-center p-12">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="flex items-end justify-between mb-10 animate-enter">
          <div>
            <h1 className="text-[64px] font-black uppercase leading-[0.85] tracking-tight">
              Cards
            </h1>
            <p className="mt-3 font-mono text-base text-text-secondary">
              {formatUSDC(tokenBalance)} available
            </p>
          </div>
          {cards.length > 0 && (
            <button
              onClick={() => {
                setShowCreate(!showCreate);
                setSelectedCard(null);
              }}
              className="border border-border text-text-secondary font-mono text-base uppercase tracking-widest px-6 py-3 hover:border-accent hover:text-accent transition-colors duration-150"
            >
              {showCreate ? "Cancel" : "+ New"}
            </button>
          )}
        </div>

        {/* Card stack */}
        {cards.length === 0 && !showCreate ? (
          <GhostCard onCreate={() => setShowCreate(true)} />
        ) : (
          <div
            className="relative"
            style={{
              height: showCreate
                ? undefined
                : selectedCard
                  ? undefined
                  : `calc(${100}% + ${(cards.length - 1) * STACK_OFFSET}px)`,
            }}
          >
            {/* Draft card on top */}
            {showCreate && (
              <div className="mb-6">
                <DraftCard onClose={() => setShowCreate(false)} />
              </div>
            )}

            {/* Existing cards */}
            {selectedCard ? (
              /* Selected view: selected card full, others hidden */
              <>
                {cards.map((card, i) => {
                  const isSelected = selectedCard === card.address;
                  if (!isSelected) return null;
                  return (
                    <CreditCard
                      key={card.address}
                      card={card}
                      index={i}
                      isSelected
                      onSelect={() => setSelectedCard(null)}
                    />
                  );
                })}
                {/* Back button */}
                <button
                  onClick={() => setSelectedCard(null)}
                  className="mt-4 font-mono text-sm uppercase tracking-widest text-text-ghost hover:text-accent transition-colors"
                >
                  ← All Cards
                </button>
              </>
            ) : (
              /* Stack view */
              <div
                className="relative"
                style={{
                  paddingBottom: `${(cards.length - 1) * STACK_OFFSET}px`,
                }}
              >
                {cards.map((card, i) => {
                  const fromTop = i;
                  const zIndex = cards.length - i;
                  return (
                    <CreditCard
                      key={card.address}
                      card={card}
                      index={i}
                      isSelected={false}
                      onSelect={() => {
                        setSelectedCard(card.address);
                        setShowCreate(false);
                      }}
                      style={{
                        position: i === 0 ? "relative" : "absolute",
                        top: i === 0 ? 0 : `${fromTop * STACK_OFFSET}px`,
                        left: 0,
                        right: 0,
                        zIndex,
                        transform: `scale(${1 - fromTop * 0.03})`,
                        transformOrigin: "top center",
                        filter: `brightness(${1 - fromTop * 0.15})`,
                        animationDelay: `${(i + 1) * 50}ms`,
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
