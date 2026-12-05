"use client";

/**
 * 一排「選一個」的按鈕（畫面顏色、用圖看／用表格看）。
 * 每顆 ≥ 44px 高、彼此間隔 8px（易讀標準 §2），目前選的那顆用 aria-pressed 告訴螢幕閱讀器，外觀也換成強調色。
 * 群組名稱：有看得到的標題就傳 labelledBy（標題的 id），沒有就傳 ariaLabel。
 */
export default function ChoiceButtons<T extends string>({
  options,
  value,
  onChange,
  labelledBy,
  ariaLabel,
  className = "",
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  labelledBy?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : ariaLabel} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className="min-h-11 px-3 rounded-lg border text-sm whitespace-nowrap cursor-pointer transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            style={
              active
                ? { color: "var(--accent-primary)", background: "var(--accent-primary-dim)", borderColor: "var(--border-accent)", fontWeight: 600 }
                : { color: "var(--text-secondary)", borderColor: "var(--border-chip)" }
            }
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
