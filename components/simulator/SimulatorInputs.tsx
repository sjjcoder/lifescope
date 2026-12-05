"use client";

import React, { useId, useState } from "react";
import { formatMoneyReading } from "@/lib/money";
import { snapToRange } from "@/lib/slider";

// 格式化完整數字（帶千分位）。decimals > 0 時保留該位數的小數（供 step 為小數的欄位，如摩擦損耗 0.1% 使用）。
export function formatNumber(num: number, decimals: number = 0): string {
  if (decimals <= 0) return Math.round(num).toLocaleString("zh-TW");
  const fixed = Number(num.toFixed(decimals));
  return fixed.toLocaleString("zh-TW", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

// 依 step 大小推算應保留的小數位數（0.1 -> 1, 0.5 -> 1, 1 或 5000 -> 0）
function getDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step === 0) return 0;
  const str = step.toString();
  const dotIndex = str.indexOf(".");
  return dotIndex === -1 ? 0 : str.length - dotIndex - 1;
}

// 依小數位數四捨五入，避免浮點數加減（如 0.1 + 0.2）造成的誤差殘留
function roundToDecimals(value: number, decimals: number): number {
  return decimals > 0 ? Number(value.toFixed(decimals)) : Math.round(value);
}

// 把使用者輸入的千分位字串轉回數字：先濾掉逗號等格式字元，保留負號與小數點
function parseFormattedNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

// 打字途中的內容轉成數字：空白或不是數字時回傳 NaN（讀數會顯示「請輸入數字」，而不是假裝成 0）
function parseDraftNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  return cleaned === "" ? NaN : Number(cleaned);
}

/** 單位是「元」的欄位要在下方顯示「= 1,250 萬元」的白話讀數 */
function isMoneyUnit(unit: string): boolean {
  return unit === "元";
}

/**
 * 金額欄位下方的即時讀數，例如「= 1,250 萬元」，打字或拉滑桿時跟著變。
 * 不設 aria-live：數字框用 aria-describedby 指到這裡，聚焦時螢幕閱讀器就會唸；滑桿自己有 aria-valuetext。
 * 設成 live region 的話，滑桿每動一格會唸兩次、載入劇本時一口氣唸出一串沒有欄位名稱的金額、打字時每按一鍵唸一次。
 */
export function MoneyReading({ amount, id, className = "" }: { amount: number; id?: string; className?: string }) {
  const reading = formatMoneyReading(amount);
  return (
    <p
      id={id}
      className={`text-sm number-display ${className}`}
      style={{ color: "var(--text-secondary)" }}
    >
      {reading === null ? "請輸入數字" : `= ${reading}`}
    </p>
  );
}

// 千分位數字輸入框：編輯中顯示原始數字（方便打字、貼上），失焦/送出才格式化成千分位顯示。
// 用 type="text" + inputMode="decimal"，兼顧手機數字鍵盤與逗號顯示（原生 type="number" 無法顯示逗號）。
// onDraftChange：打字途中每次變動都回報目前的數字（給下方的「萬／億」讀數用）；送出後回報 null。
function FormattedNumberInput({
  value,
  onCommit,
  onDraftChange,
  className,
  min,
  max,
  decimals = 0,
  ariaLabel,
  ariaDescribedBy,
  id,
}: {
  value: number;
  onCommit: (v: number) => void;
  onDraftChange?: (draft: number | null) => void;
  className?: string;
  min?: number;
  max?: number;
  decimals?: number;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  id?: string;
}) {
  const [text, setText] = useState(formatNumber(value, decimals));
  const [isEditing, setIsEditing] = useState(false);
  const [prevValue, setPrevValue] = useState(value);

  // 外部值變動（滑桿、載入劇本）時同步顯示文字；使用者正在打字時不要覆蓋
  if (value !== prevValue) {
    setPrevValue(value);
    if (!isEditing) setText(formatNumber(value, decimals));
  }

  const commit = () => {
    setIsEditing(false);
    // 一律依顯示的位數四捨五入（decimals 是 0 就取整數），框裡顯示的數字和存下來、拿去試算的數字才會一樣。
    // 以前只有小數欄位會四捨五入：寬限期打 2.5，框裡顯示 3，試算卻用 2 年，畫面也沒有任何說明。
    let n = roundToDecimals(parseFormattedNumber(text), decimals);
    if (min !== undefined && n < min) n = min;
    if (max !== undefined && n > max) n = max;
    setText(formatNumber(n, decimals));
    onDraftChange?.(null);
    onCommit(n);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      id={id}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      value={text}
      onFocus={() => {
        setIsEditing(true);
        setText(String(parseFormattedNumber(text)));
      }}
      onChange={(e) => {
        setText(e.target.value);
        onDraftChange?.(parseDraftNumber(e.target.value));
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
}

// 手風琴/收合區塊的開關軌道視覺（純樣式，不含互動）。互動交給外層 <label> 原生托管的 checkbox，
// 避免「外層 onClick + 內層 checkbox」疊加造成的雙重觸發問題。
// 顏色只用 globals.css 的 --toggle-off／--toggle-on-*（colorClass 例如 "peer-checked:bg-[var(--toggle-on-pink)]"），
// 開、關兩種狀態的圓鈕與軌道對比都由 scripts/check-contrast.mjs 量過。
export function ToggleTrack({ colorClass = "" }: { colorClass?: string }) {
  return (
    <div
      className={`w-9 h-5 rounded-full bg-[var(--toggle-off)] peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all after:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[var(--bg-secondary)] transition-colors relative shrink-0 ${colorClass}`}
      style={{ "--tw-ring-color": "var(--accent-primary)" } as React.CSSProperties}
    />
  );
}

export function SliderInput({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  id,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  unit: string;
  id: string;
  hint?: string;
}) {
  const [localValue, setLocalValue] = useState(value);
  const [currentMax, setCurrentMax] = useState(max);
  const [prevValue, setPrevValue] = useState(value);
  const [prevMax, setPrevMax] = useState(max);
  // 數字框打字途中的值（還沒送出）；null 代表沒有在打字，讀數就顯示目前的值
  const [draft, setDraft] = useState<number | null>(null);
  // 按 −／+ 之後給螢幕閱讀器唸的一句話（焦點留在按鈕上，聽不到數字變成多少）。
  // 只有按這一欄的按鈕才會改，載入劇本、拉滑桿、打字都不會觸發，所以不會一次唸出一串金額。
  const [stepAnnouncement, setStepAnnouncement] = useState("");
  const decimals = getDecimalPlaces(step);
  const isMoney = isMoneyUnit(unit);
  const readingId = `${id}-reading`;
  // 滑桿只能停在 min + n × step，瀏覽器會把 localValue 對齊過去。滑桿的 value 與 aria-valuetext 都用對齊後的值，
  // 螢幕閱讀器唸的就是滑桿真正的位置（數字框和試算仍用使用者打的精確金額 localValue）
  const sliderValue = snapToRange(localValue, min, currentMax, step);
  const moneyText = isMoney ? formatMoneyReading(sliderValue) : null;

  // 外部 props 變動（例如載入劇本、其他頁籤改了同一個值）時同步局部狀態。
  // 用「記住上一次 props」在 render 期間調整，而不是 useEffect，避免多一輪 render 與畫面閃動。
  if (value !== prevValue) {
    setPrevValue(value);
    setLocalValue(value);
    if (value > currentMax) setCurrentMax(Math.ceil(value * 1.5));
  }
  if (max !== prevMax) {
    setPrevMax(max);
    if (max > currentMax || (max !== currentMax && value <= max)) setCurrentMax(max);
  }

  const handleRangeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalValue(Number(e.target.value));
  };

  const handleRangeCommit = () => {
    onChange(localValue);
  };

  const announceStep = (newVal: number) => {
    const reading = isMoney ? formatMoneyReading(newVal) : null;
    setStepAnnouncement(`${label}：${reading ?? `${formatNumber(newVal, decimals)} ${unit}`}`);
  };

  const handleIncrement = () => {
    const newVal = roundToDecimals(localValue + step, decimals);
    if (newVal > currentMax) {
      setCurrentMax(Math.ceil(newVal * 1.5));
    }
    setLocalValue(newVal);
    onChange(newVal);
    announceStep(newVal);
  };

  const handleDecrement = () => {
    const newVal = Math.max(min, roundToDecimals(localValue - step, decimals));
    setLocalValue(newVal);
    onChange(newVal);
    announceStep(newVal);
  };

  // − / + 按鈕：44×44px 的實際按鈕（易讀標準：可點的東西 ≥ 44px），放在滑桿兩側。
  // 數字框在第一列右邊，正下方就是 + 按鈕和滑桿軌道（軌道整條可點），所以兩列之間留 8px（mb-2）。
  const stepButtonClass =
    "w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border transition-all text-xl font-bold select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2";
  const stepButtonStyle = {
    borderColor: "var(--border-chip)",
    background: "var(--bg-secondary)",
    color: "var(--text-primary)",
    "--tw-ring-color": "var(--accent-primary)",
  } as React.CSSProperties;

  return (
    <div className="mb-6">
      {/* 第一列：名稱 + 數字輸入框；畫面窄時數字框自動換到下一行，不會擠出畫面 */}
      <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-2 mb-2">
        <label htmlFor={id} className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
          {label}
        </label>
        <div className="flex items-center gap-1.5 ml-auto">
          <FormattedNumberInput
            value={localValue}
            onCommit={(v) => {
              setLocalValue(v);
              if (v > currentMax) setCurrentMax(Math.ceil(v * 1.5));
              onChange(v < min ? min : v);
            }}
            onDraftChange={isMoney ? setDraft : undefined}
            ariaLabel={label}
            ariaDescribedBy={isMoney ? readingId : undefined}
            min={min}
            decimals={decimals}
            className="input-field text-right !w-32 !py-1 !px-2 number-display focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          />
          <span className="text-sm shrink-0 min-w-5" style={{ color: "var(--text-secondary)" }}>{unit}</span>
        </div>
      </div>
      {/* 金額的白話讀數，緊貼在數字框下方（例如「= 1,250 萬元」），打字、拉滑桿、按 −／+ 都會跟著變 */}
      {isMoney && <MoneyReading id={readingId} amount={draft ?? localValue} className="text-right -mt-1 mb-2" />}
      {/* 第二列：− 滑桿 + */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleDecrement}
          aria-label={`減少${label}`}
          className={stepButtonClass}
          style={stepButtonStyle}
        >
          −
        </button>
        <input
          type="range"
          id={id}
          aria-label={label}
          // 金額滑桿讓螢幕閱讀器唸「1,250 萬元」，而不是一長串數字
          aria-valuetext={moneyText ?? undefined}
          value={sliderValue}
          onChange={handleRangeChange}
          onMouseUp={handleRangeCommit}
          onTouchEnd={handleRangeCommit}
          onKeyUp={handleRangeCommit}
          onBlur={handleRangeCommit}
          min={min}
          max={currentMax}
          step={step}
          className="flex-1 min-w-0 cursor-ew-resize"
        />
        <button
          type="button"
          onClick={handleIncrement}
          aria-label={`增加${label}`}
          className={stepButtonClass}
          style={stepButtonStyle}
        >
          +
        </button>
      </div>
      {hint && <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--text-secondary)" }}>{hint}</p>}
      {/* 只給螢幕閱讀器：按 −／+ 後唸「月支出：3 萬元」，含欄位名稱 */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">{stepAnnouncement}</span>
    </div>
  );
}

/**
 * 「？」說明按鈕：點一下打開、再點一下收起（易讀標準：說明一律點擊打開，不靠滑鼠移上去）。
 * 按鈕本身 44×44px；說明文字用 hidden 收起，aria-controls 永遠指得到元素。
 */
export function ExplainToggle({ term, children }: { term: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${term}是什麼意思？`}
        onClick={() => setOpen((o) => !o)}
        className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
      >
        <span
          aria-hidden="true"
          className="w-7 h-7 inline-flex items-center justify-center rounded-full border text-sm font-bold"
          style={{
            borderColor: open ? "var(--accent-primary)" : "var(--border-chip)",
            color: open ? "var(--accent-primary)" : "var(--text-secondary)",
            background: "var(--bg-secondary)",
          }}
        >
          ?
        </span>
      </button>
      <span id={panelId} hidden={!open} className="basis-full text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        {children}
      </span>
    </>
  );
}


export function CompactInput({
  label,
  value,
  onChange,
  unit,
  step = 1,
  min,
  max,
  explain,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  unit: string;
  step?: number;
  min?: number;
  max?: number;
  /** 白話說明；有給就在名稱旁邊放一個「？」，點了才展開 */
  explain?: React.ReactNode;
}) {
  const inputId = useId();
  const readingId = `${inputId}-reading`;
  const isMoney = isMoneyUnit(unit);
  const [draft, setDraft] = useState<number | null>(null);
  return (
    <div>
      {/* 「？」按鈕（44px）就在輸入框正上方，兩者之間留 8px（mb-2），避免點錯 */}
      <div className="flex flex-wrap items-center gap-x-1 min-h-11 mb-2">
        <label htmlFor={inputId} className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>{label}</label>
        {explain && <ExplainToggle term={label}>{explain}</ExplainToggle>}
      </div>
      <div className="flex items-center gap-1.5">
        <FormattedNumberInput
          id={inputId}
          value={value}
          onCommit={onChange}
          onDraftChange={isMoney ? setDraft : undefined}
          ariaDescribedBy={isMoney ? readingId : undefined}
          min={min}
          max={max}
          decimals={getDecimalPlaces(step)}
          className="input-field !py-1.5 !px-2 number-display flex-1 min-w-0 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
        />
        <span className="text-sm shrink-0 min-w-4" style={{ color: "var(--text-secondary)" }}>{unit}</span>
      </div>
      {isMoney && <MoneyReading id={readingId} amount={draft ?? value} className="text-right mt-1" />}
    </div>
  );
}

export function SectionHeader({
  icon,
  title,
  colorHex,
  bgColorHex,
}: {
  icon: string;
  title: string;
  colorHex: string;
  bgColorHex: string;
}) {
  return (
    <h2 className="font-bold text-lg mb-5 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
      <span className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shadow-sm" style={{ background: bgColorHex, color: colorHex }}>
        {icon}
      </span>
      {title}
    </h2>
  );
}

export function SubSectionHeader({
  title,
  colorHex,
  checked,
  onChange,
  toggleColorClass,
  children,
}: {
  title: string;
  colorHex: string;
  /** 提供 checked+onChange 時，整列標題（含圖示與文字）都會變成可點擊的開關；不提供時維持純標題分段用法 */
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  toggleColorClass?: string;
  children?: React.ReactNode;
}) {
  const titleContent = (
    <span className="text-base font-bold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
      <span className="w-1.5 h-4 rounded-full shadow-sm shrink-0" style={{ background: colorHex }} />
      {title}
    </span>
  );

  return (
    <div className="mt-8 mb-5 border-t pt-6" style={{ borderColor: "var(--border-subtle)" }}>
      {onChange ? (
        // 整列包在同一個 <label> 裡：點文字、色點或開關都會原生觸發 checkbox，
        // 不用另外寫 onClick，也不會有「外層點擊 + 內層 checkbox」疊加雙重觸發的風險。
        <label className="flex items-center justify-between gap-3 min-h-11 cursor-pointer select-none -m-2 p-2 rounded-lg transition-colors hover:bg-[var(--bg-hover)]">
          <input
            type="checkbox"
            className="sr-only peer"
            checked={!!checked}
            onChange={(e) => onChange(e.target.checked)}
          />
          {titleContent}
          <ToggleTrack colorClass={toggleColorClass} />
        </label>
      ) : (
        <div className="flex items-center justify-between">
          {titleContent}
          {children}
        </div>
      )}
    </div>
  );
}

export function InfoBox({
  children,
  colorHex,
  dashed = false,
  className = "",
}: {
  children: React.ReactNode;
  colorHex: string;
  dashed?: boolean;
  className?: string;
}) {
  // 十六進位色直接加透明度（#rrggbb08 ≈ 3%、#rrggbb30 ≈ 19%）；傳進來的是 CSS 變數（例如 var(--accent-warning)）時
  // 不能這樣接字串，改用 color-mix 算出同樣的淡色（舊瀏覽器不支援時只是少了淡底，字的顏色不受影響）。
  const isHex = colorHex.startsWith("#");
  const tint = isHex ? `${colorHex}08` : `color-mix(in srgb, ${colorHex} 3%, transparent)`;
  const edge = isHex ? `${colorHex}30` : `color-mix(in srgb, ${colorHex} 19%, transparent)`;
  return (
    <div
      className={`p-3.5 rounded-xl mb-4 ${className}`}
      style={{
        background: tint,
        border: `1px ${dashed ? "dashed" : "solid"} ${edge}`,
      }}
    >
      {children}
    </div>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  colorClass,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  colorClass: string;
}) {
  return (
    <label className="relative inline-flex items-center justify-center min-w-11 min-h-11 cursor-pointer">
      <input type="checkbox" className="sr-only peer" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <ToggleTrack colorClass={colorClass} />
    </label>
  );
}

export function StatCard({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="stat-card min-w-0">
      <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>{label}</p>
      <p className="text-2xl font-bold number-display break-words" style={{ color: color || "var(--text-primary)" }}>{value}</p>
      {sub && <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>{sub}</p>}
    </div>
  );
}
