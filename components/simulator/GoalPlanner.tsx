"use client";

import React, { useMemo } from "react";
import {
  BasicParams,
  calculateRequiredMonthlyInvestment,
  calculateRequiredReturn,
  calculateRequiredYears,
  projectGoalFutureValue,
} from "@/lib/calculator";
import GoalComparisonChart from "@/components/charts/GoalComparisonChart";
import type { GoalTrajectoryPoint } from "@/lib/chartData";
import { SectionHeader, SliderInput, InfoBox, formatNumber } from "./SimulatorInputs";
import { SHARED_SETTINGS_LABEL, TAB_LABELS } from "@/lib/labels";
import { GOAL_FIELD_RANGES } from "@/lib/defaults";
import { MAX_MONEY_INPUT } from "@/lib/money";

const TARGET_ASSET_PRESETS = [
  { label: "2000萬", value: 20000000 },
  { label: "3000萬", value: 30000000 },
  { label: "5000萬", value: 50000000 },
  { label: "1億", value: 100000000 },
];

const TARGET_YEARS_PRESETS = [
  { label: "10年", value: 10 },
  { label: "20年", value: 20 },
  { label: "30年", value: 30 },
];

function PresetChips<T extends number>({
  presets,
  activeValue,
  onSelect,
}: {
  presets: { label: string; value: T }[];
  activeValue: T;
  onSelect: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 mt-2 mb-1">
      {presets.map((p) => {
        const isSelected = activeValue === p.value;
        return (
          <button
            key={p.label}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(p.value)}
            className={`chip-size rounded-full border transition-all cursor-pointer active:scale-95 ${isSelected ? "" : "chip-button"}`}
            style={
              isSelected
                ? {
                    borderColor: "var(--accent-primary)",
                    background: "var(--accent-primary-dim)",
                    color: "var(--accent-primary)",
                    fontWeight: 600,
                  }
                : undefined
            }
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

interface GoalTargets {
  targetAssets: number;
  setTargetAssets: (v: number) => void;
  targetYears: number;
  setTargetYears: (v: number) => void;
}

interface GoalPlannerInputsProps extends GoalTargets {
  basicParams: BasicParams;
  updateBasic: <K extends keyof BasicParams>(key: K, val: BasicParams[K]) => void;
}

// 左側輸入面板：目前每月投資額（與其他頁籤共用同一份設定）+ 這個分頁自己的兩個目標參數
export function GoalPlannerInputs({
  targetAssets,
  setTargetAssets,
  targetYears,
  setTargetYears,
  basicParams,
  updateBasic,
}: GoalPlannerInputsProps) {
  return (
    <>
      <SectionHeader icon="🎯" title="設定回推目標" colorHex="var(--accent-secondary)" bgColorHex="var(--accent-secondary-dim)" />
      <SliderInput
        id="goalMonthlyInvestment"
        label="月投資額"
        value={basicParams.monthlyInvestment}
        onChange={(v) => updateBasic("monthlyInvestment", v)}
        min={0}
        max={1000000}
        hardMax={MAX_MONEY_INPUT}
        step={5000}
        unit="元"
        hint={`和「${TAB_LABELS.basic}」「${TAB_LABELS.mc}」共用。這裡改了，其他分頁也會跟著改。`}
      />

      <div className="mt-6">
        <SliderInput
          id="targetAssets"
          label="目標淨資產"
          value={targetAssets}
          onChange={setTargetAssets}
          min={1000000}
          max={200000000}
          hardMax={MAX_MONEY_INPUT}
          step={1000000}
          unit="元"
        />
      </div>
      <PresetChips presets={TARGET_ASSET_PRESETS} activeValue={targetAssets} onSelect={setTargetAssets} />

      <div className="mt-6">
        <SliderInput
          id="targetYears"
          label="預計達成年限"
          value={targetYears}
          onChange={setTargetYears}
          min={1}
          max={50}
          hardMax={GOAL_FIELD_RANGES.targetYears.max}
          step={1}
          unit="年"
        />
      </div>
      <PresetChips presets={TARGET_YEARS_PRESETS} activeValue={targetYears} onSelect={setTargetYears} />

      <p className="text-sm mt-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        💡 現有資產、年化報酬率和年調薪幅度，用的是上方「{SHARED_SETTINGS_LABEL}」。這一頁不算借貸、保費和人生大事。
      </p>
    </>
  );
}

interface GoalPlannerResultsProps extends Pick<GoalTargets, "targetAssets" | "targetYears"> {
  currentAssets: number;
  currentReturn: number;
  currentInvestment: number;
  salaryGrowthRate: number;
}

// 右側結果面板：三種回推槓桿 + 目前步調 vs 所需步調 對比曲線
export function GoalPlannerResults({
  currentAssets,
  currentReturn,
  currentInvestment,
  salaryGrowthRate,
  targetAssets,
  targetYears,
}: GoalPlannerResultsProps) {
  const requiredMonthly = useMemo(
    () => calculateRequiredMonthlyInvestment(targetAssets, targetYears, currentReturn, currentAssets, salaryGrowthRate),
    [targetAssets, targetYears, currentReturn, currentAssets, salaryGrowthRate]
  );

  const requiredReturn = useMemo(
    () => calculateRequiredReturn(targetAssets, targetYears, currentInvestment, currentAssets, salaryGrowthRate),
    [targetAssets, targetYears, currentInvestment, currentAssets, salaryGrowthRate]
  );

  const requiredYears = useMemo(
    () => calculateRequiredYears(targetAssets, currentInvestment, currentReturn, currentAssets, salaryGrowthRate),
    [targetAssets, currentInvestment, currentReturn, currentAssets, salaryGrowthRate]
  );

  const trajectory: GoalTrajectoryPoint[] = useMemo(() => {
    const points: GoalTrajectoryPoint[] = [];
    for (let year = 0; year <= targetYears; year++) {
      const months = year * 12;
      points.push({
        year,
        current: projectGoalFutureValue(currentAssets, currentInvestment, currentReturn, months, salaryGrowthRate),
        required: projectGoalFutureValue(currentAssets, requiredMonthly, currentReturn, months, salaryGrowthRate),
      });
    }
    return points;
  }, [currentAssets, currentReturn, currentInvestment, requiredMonthly, targetYears, salaryGrowthRate]);

  const yearsGap = requiredYears === null ? null : Math.round((requiredYears - targetYears) * 10) / 10;
  const growthNote = salaryGrowthRate > 0 ? `、每年調薪 ${salaryGrowthRate}%` : "";

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <InfoBox colorHex="#10b981" dashed className="flex flex-col justify-between !mb-0">
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>第一年每月至少要投資</p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>（假設年化報酬率 {currentReturn}%{growthNote}）</p>
          </div>
          <p className="text-xl font-bold mt-2" style={{ color: "var(--text-success)" }}>
            {requiredMonthly > 0 ? `${formatNumber(requiredMonthly)} 元` : "0 元（現有資產已經夠了）"}
          </p>
          <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            你現在每月投資：{formatNumber(currentInvestment)} 元
          </p>
        </InfoBox>

        <InfoBox colorHex="#3b82f6" dashed className="flex flex-col justify-between !mb-0">
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>需要的年化報酬率</p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>（假設每月投入 {formatNumber(currentInvestment)} 元{growthNote}）</p>
          </div>
          <p className="text-xl font-bold mt-2" style={{ color: "var(--text-info)" }}>
            {requiredReturn !== null ? `${requiredReturn}%` : "超過 100%（目標可能太高）"}
          </p>
          <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            你現在設定的報酬率：{currentReturn}%
          </p>
        </InfoBox>

        <InfoBox colorHex="#f59e0b" dashed className="flex flex-col justify-between !mb-0">
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>照現在的步調，要幾年</p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>（月投資 {formatNumber(currentInvestment)} 元、報酬率 {currentReturn}%{growthNote}）</p>
          </div>
          <p className="text-xl font-bold mt-2" style={{ color: "var(--text-warning)" }}>
            {requiredYears !== null ? `${requiredYears} 年` : "超過 100 年（目標可能太高）"}
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--text-primary)" }}>
            目標是 {targetYears} 年
            {yearsGap !== null && (yearsGap <= 0 ? `，可以提早 ${Math.abs(yearsGap)} 年 ✅` : `，會晚 ${yearsGap} 年 ⚠️`)}
          </p>
        </InfoBox>
      </div>

      <div className="glass-card p-5">
        <h3 className="font-semibold text-base mb-4" style={{ color: "var(--text-primary)" }}>照目前步調，和要達成目標的步調比一比</h3>
        <GoalComparisonChart data={trajectory} targetAssets={targetAssets} />
      </div>
    </>
  );
}
