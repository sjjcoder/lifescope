"use client";

import React from "react";
import { BasicParams, MCParams, formatTWD } from "@/lib/calculator";
import {
  SectionHeader,
  SliderInput,
  SubSectionHeader,
  InfoBox,
} from "./SimulatorInputs";
import LeverageBlock from "./LeverageBlock";
import { MC_RUN_BUTTON_LABEL, PHASE_LABELS, SHARED_SETTINGS_LABEL } from "@/lib/labels";
import { MC_FIELD_RANGES } from "@/lib/defaults";
import { MAX_MONEY_INPUT } from "@/lib/money";

// events[].year 是「第一次大跌之後第幾年」：0 = 你選的那一年，8 = 8 年後
export const CRISIS_SCENARIOS = [
  { id: "none", name: "沒有額外大跌", events: [], description: "只有平常的每年漲跌，沒有額外的大跌。" },
  { id: "custom", name: "自己設定一次大跌", events: [], description: "你自己決定第幾年大跌、跌多少。" },
  { id: "dotcom_2008", name: "網路泡沫＋金融海嘯（兩次大跌）", events: [{ year: 0, drop: 40 }, { year: 8, drop: 50 }], description: "仿照網路泡沫，先跌 40%。8 年後再仿照金融海嘯，跌 50%。" },
  { id: "great_depression", name: "1929 經濟大恐慌（連跌三年）", events: [{ year: 0, drop: 30 }, { year: 1, drop: 25 }, { year: 2, drop: 25 }], description: "仿照美股史上最慘的一段：連續三年，分別跌 30%、25%、25%。" },
  { id: "covid_inflation", name: "疫情大跌＋通膨升息（兩年內兩次）", events: [{ year: 0, drop: 30 }, { year: 2, drop: 25 }], description: "仿照疫情時突然大跌 30%。兩年後，又因通膨升息再跌 25%。" },
];

interface MonteCarloTabProps {
  mcParams: MCParams;
  updateMC: <K extends keyof MCParams>(key: K, val: MCParams[K]) => void;
  basicParams: BasicParams;
  updateBasic: <K extends keyof BasicParams>(key: K, val: BasicParams[K]) => void;
  isLeverageEnabled: boolean;
  setIsLeverageEnabled: (v: boolean) => void;
  computedMonthlyLoan: number;
  runMonteCarlo: () => Promise<void>;
  isLoadingMC: boolean;
}

export default function MonteCarloTab({
  mcParams,
  updateMC,
  basicParams,
  updateBasic,
  isLeverageEnabled,
  setIsLeverageEnabled,
  computedMonthlyLoan,
  runMonteCarlo,
  isLoadingMC,
}: MonteCarloTabProps) {
  const activeScenario = CRISIS_SCENARIOS.find((s) => s.id === mcParams.scenarioId);

  // 退休提領期用的是上方「基本設定」的現有資產，但那組預設值是為累積期設計的（50 萬）。
  // 用 4% 法則粗略檢查：被動收入撐不起年支出時，成功率必然趨近 0，先講清楚原因免得使用者誤以為是工具壞了。
  const yearlyExpense = basicParams.monthlyExpense * 12;
  const isUnderfunded = basicParams.currentAssets * 0.04 < yearlyExpense;

  return (
    <>
      <SectionHeader
        icon="🎲"
        title="1,000 種未來試算的設定"
        colorHex="#f59e0b"
        bgColorHex="rgba(245, 158, 11, 0.15)"
      />

      <div role="group" aria-label="試算哪一段人生" className="flex gap-2 mb-5 p-1 rounded-xl" style={{ background: "var(--bg-secondary)" }}>
        {([
          ["accumulation", PHASE_LABELS.accumulation],
          ["decumulation", PHASE_LABELS.decumulation],
        ] as const).map(([phase, label]) => {
          const active = mcParams.phase === phase;
          return (
            <button
              key={phase}
              type="button"
              aria-pressed={active}
              className={`flex-1 min-h-11 py-2 px-2 rounded-lg text-sm leading-snug text-balance transition-all cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                active
                  ? "bg-[var(--accent-primary-dim)] text-[var(--accent-primary)] border-[var(--accent-primary)] font-semibold"
                  : "font-medium border-transparent hover:text-[var(--text-primary)]"
              }`}
              style={active ? undefined : { color: "var(--text-secondary)" }}
              onClick={() => updateMC("phase", phase)}
            >
              {/* 和 ChoiceButtons 一樣：選中的那顆有「✓」和強調色邊框，不只靠淡底分辨 */}
              {active && <span aria-hidden="true">✓ </span>}
              {label}
            </button>
          );
        })}
      </div>

      <InfoBox colorHex="#94a3b8">
        <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {mcParams.phase === "accumulation"
            ? "💡 工作存錢期：每月照「月投資額」繼續投入，不賣資產。只要每月投入比貸款和保費多，錢就不會提早用完。"
            : "⚠️ 退休花用期：不再投入，每月從資產拿錢付生活費。看看錢能不能撐到最後。"}
        </p>
        {mcParams.phase === "decumulation" && (
          <p className="text-sm mt-2 leading-relaxed" style={{ color: isUnderfunded ? "var(--accent-warning)" : "var(--text-secondary)" }}>
            📌 這裡用的是上方「{SHARED_SETTINGS_LABEL}」的<b>現有資產（目前 {formatTWD(basicParams.currentAssets)}）</b>。
            請改成你<b>退休那天</b>預計有的資產。
            {isUnderfunded && ` 照 4% 法則，每年大約可以領 ${formatTWD(basicParams.currentAssets * 0.04)}。這比一年的花費 ${formatTWD(yearlyExpense)} 少，錢很可能提早用完。`}
          </p>
        )}
      </InfoBox>

      {mcParams.phase === "accumulation" ? (
        <SliderInput
          id="monthlyInvestment"
          label="每月繼續投資"
          value={basicParams.monthlyInvestment}
          onChange={(v) => updateBasic("monthlyInvestment", v)}
          min={0}
          max={1000000}
          hardMax={MAX_MONEY_INPUT}
          step={5000}
          unit="元"
        />
      ) : (
        <SliderInput
          id="monthlyExpense"
          label="退休每月支出"
          value={basicParams.monthlyExpense}
          onChange={(v) => updateBasic("monthlyExpense", v)}
          min={0}
          max={1000000}
          hardMax={MAX_MONEY_INPUT}
          step={5000}
          unit="元"
        />
      )}

      <LeverageBlock
        isLeverageEnabled={isLeverageEnabled}
        setIsLeverageEnabled={setIsLeverageEnabled}
        basicParams={basicParams}
        updateBasic={updateBasic}
        computedMonthlyLoan={computedMonthlyLoan}
      />

      <SubSectionHeader title="📈 市場漲跌" colorHex="#f97316" />
      <SliderInput
        id="volatility"
        label="每年漲跌幅度"
        value={mcParams.volatility}
        onChange={(v) => updateMC("volatility", v)}
        min={0}
        max={40}
        hardMax={MC_FIELD_RANGES.volatility.max}
        step={1}
        unit="%"
        hint="也叫「波動率」。數字越大，好年和壞年差越多。整體股市過去大約 15%，股債各半大約 5～10%。"
      />

      <SubSectionHeader
        title="模擬歷史大股災"
        colorHex="#ef4444"
        checked={mcParams.isScenarioEnabled}
        onChange={(v) => updateMC("isScenarioEnabled", v)}
        toggleColorClass="peer-checked:bg-[var(--toggle-on-red)]"
      />

      {mcParams.isScenarioEnabled && (
        <div className="mb-4">
          <label htmlFor="crisisScenario" className="block text-base font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
            選一種股災
          </label>
          <select
            id="crisisScenario"
            className="w-full min-h-11 px-2.5 rounded-lg border text-base outline-none mb-3 font-medium transition-colors hover:border-[var(--accent-primary)] focus:border-[var(--accent-primary)]"
            style={{
              background: "var(--bg-secondary)",
              borderColor: "var(--border-chip)",
              color: "var(--text-primary)",
            }}
            value={mcParams.scenarioId}
            onChange={(e) => updateMC("scenarioId", e.target.value)}
          >
            {CRISIS_SCENARIOS.filter((s) => s.id !== "none").map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <InfoBox colorHex="#ef4444" dashed>
            <p className="text-sm mb-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              💡 {activeScenario?.description || CRISIS_SCENARIOS.find((s) => s.id === "custom")?.description}
            </p>
            <SliderInput
              id="blackSwanYear"
              label="第一次大跌在第幾年"
              value={mcParams.blackSwanYear}
              onChange={(v) => updateMC("blackSwanYear", v)}
              min={1}
              max={basicParams.investmentYears}
              hardMax={basicParams.investmentYears}
              step={1}
              unit="年"
              hint="拉動滑桿，決定股災從第幾年開始。"
            />
            {mcParams.scenarioId === "custom" && (
              <SliderInput
                id="blackSwanDrop"
                label="那一年跌多少"
                value={mcParams.blackSwanDrop}
                onChange={(v) => updateMC("blackSwanDrop", v)}
                min={10}
                max={80}
                hardMax={MC_FIELD_RANGES.blackSwanDrop.max}
                step={5}
                unit="%"
              />
            )}
          </InfoBox>
        </div>
      )}

      <SubSectionHeader
        title="每年可能突發大跌"
        colorHex="#6366f1"
        checked={mcParams.isJumpEnabled}
        onChange={(v) => updateMC("isJumpEnabled", v)}
        toggleColorClass="peer-checked:bg-[var(--toggle-on-indigo)]"
      />

      {mcParams.isJumpEnabled && (
        <InfoBox colorHex="#6366f1" dashed>
          {/* 引擎的順序：先抽一般漲跌、再套突發大跌，最後歷史股災那一年整個覆寫（lib/montecarlo.ts），所以同一年不會疊加 */}
          <p className="text-sm mb-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            💡 除了上方的歷史大股災，每一年也可能突然大跌（技術上叫「跳躍擴散」）。在這裡設定每年發生的機率和跌幅。遇到歷史大股災的那一年，只算歷史跌幅，不會再加上突發大跌。
          </p>
          <SliderInput
            id="jumpProbability"
            label="每年發生的機率"
            value={mcParams.jumpProbability}
            onChange={(v) => updateMC("jumpProbability", v)}
            min={1}
            max={20}
            hardMax={MC_FIELD_RANGES.jumpProbability.max}
            step={1}
            unit="%"
          />
          <SliderInput
            id="jumpImpact"
            label="每次跌多少"
            value={mcParams.jumpImpact}
            onChange={(v) => updateMC("jumpImpact", v)}
            min={5}
            max={50}
            hardMax={MC_FIELD_RANGES.jumpImpact.max}
            step={5}
            unit="%"
          />
        </InfoBox>
      )}

      <SubSectionHeader
        title="股災時自動省錢"
        colorHex="#10b981"
        checked={mcParams.isDynamic}
        onChange={(v) => updateMC("isDynamic", v)}
        toggleColorClass="peer-checked:bg-[var(--toggle-on-emerald)]"
      />

      {mcParams.isDynamic && (
        <InfoBox colorHex="#10b981" dashed>
          <p className="text-sm mb-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            🛡️ 前一年市場下跌時，這一年的生活費自動少花一些（彈性提領）。只在「退休花用期」有作用。
          </p>
          <SliderInput
            id="dynamicRatio"
            label="那一年少花幾 %"
            value={mcParams.dynamicRatio}
            onChange={(v) => updateMC("dynamicRatio", v)}
            min={5}
            max={50}
            hardMax={MC_FIELD_RANGES.dynamicRatio.max}
            step={5}
            unit="%"
          />
        </InfoBox>
      )}

      {/* 主要按鈕：深色字配亮綠底（原本白字只有 1.9:1），試算中不淡化文字，改用游標與 aria-busy 表示 */}
      <button
        type="button"
        onClick={runMonteCarlo}
        disabled={isLoadingMC}
        aria-busy={isLoadingMC}
        className="w-full mt-5 min-h-12 py-3.5 rounded-xl text-base font-bold flex items-center justify-center transition-all cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        style={{ background: "var(--accent-primary)", color: "var(--bg-primary)", "--tw-ring-color": "var(--accent-primary)", "--tw-ring-offset-color": "var(--bg-secondary)" } as React.CSSProperties}
      >
        {isLoadingMC ? (
          <span className="flex items-center gap-2">
            <svg aria-hidden="true" className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            正在試算 1,000 種未來…
          </span>
        ) : (
          `🚀 ${MC_RUN_BUTTON_LABEL}`
        )}
      </button>
    </>
  );
}
