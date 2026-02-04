import type { TaskStep } from "../context/WalletContext";

export function TaskLog({
  steps,
  size = "default",
}: {
  steps: TaskStep[];
  size?: "default" | "compact";
}) {
  if (steps.length === 0) return null;

  const textSize = size === "compact" ? "text-sm" : "text-base";
  const gap = size === "compact" ? "gap-2" : "gap-3";

  return (
    <div className={`flex flex-col ${gap}`}>
      {steps.map((step, i) => (
        <div
          key={i}
          className={`flex items-start gap-3 font-mono ${textSize} animate-enter`}
          style={{ animationDelay: `${i * 30}ms` }}
        >
          {/* Status indicator */}
          <span className="w-5 shrink-0 text-center">
            {step.status === "done" && (
              <span className="text-accent">✓</span>
            )}
            {step.status === "active" && (
              <span className="text-accent">&gt;</span>
            )}
            {step.status === "error" && (
              <span className="text-error">✗</span>
            )}
          </span>

          {/* Message */}
          <span
            className={
              step.status === "done"
                ? "text-text-ghost"
                : step.status === "error"
                  ? "text-error"
                  : "text-text"
            }
          >
            {step.message}
            {step.status === "active" && (
              <span className="blink ml-1">█</span>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
