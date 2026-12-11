"use client";

import React from "react";
import { BasicParams } from "@/lib/calculator";
import { BASIC_FIELD_RANGES } from "@/lib/defaults";
import { MAX_MONEY_INPUT } from "@/lib/money";
import {
  SubSectionHeader,
  InfoBox,
  SliderInput,
  formatNumber,
} from "./SimulatorInputs";

interface LeverageBlockProps {
  isLeverageEnabled: boolean;
  setIsLeverageEnabled: (v: boolean) => void;
  basicParams: BasicParams;
  updateBasic: <K extends keyof BasicParams>(key: K, val: BasicParams[K]) => void;
  computedMonthlyLoan: number;
}

export default function LeverageBlock({
  isLeverageEnabled,
  setIsLeverageEnabled,
  basicParams,
  updateBasic,
  computedMonthlyLoan,
}: LeverageBlockProps) {
  return (
    <>
      <SubSectionHeader
        title="⚖️ 借信貸來投資（槓桿）"
        colorHex="#3b82f6"
        checked={isLeverageEnabled}
        onChange={(v) => {
          setIsLeverageEnabled(v);
          if (!v) updateBasic("leverageAmount", 0);
        }}
        toggleColorClass="peer-checked:bg-[var(--toggle-on-blue)]"
      />

      {isLeverageEnabled && (
        <InfoBox colorHex="#3b82f6" dashed>
          <div className="p-3 mb-5 rounded-lg bg-[var(--bg-warning-soft)] border border-amber-500/20 text-sm leading-relaxed" style={{ color: "var(--text-warning)" }}>
            ⚠️ <b>提醒：</b>每月要還的本金和利息，會先從「月投資額」扣掉。不夠扣時，會賣掉部分投資來還。
          </div>
          <SliderInput id="leverageAmount" label="借多少錢" value={basicParams.leverageAmount || 0} onChange={(v) => updateBasic("leverageAmount", v)} min={0} max={20000000} hardMax={MAX_MONEY_INPUT} step={100000} unit="元" />
          <SliderInput id="leverageRate" label="貸款年利率" value={basicParams.leverageRate || 0} onChange={(v) => updateBasic("leverageRate", v)} min={0} max={15} hardMax={BASIC_FIELD_RANGES.leverageRate.max} step={0.1} unit="%" />
          <SliderInput id="leverageYears" label="貸款年限" value={basicParams.leverageYears || 0} onChange={(v) => updateBasic("leverageYears", v)} min={1} max={30} hardMax={BASIC_FIELD_RANGES.leverageYears.max} step={1} unit="年" />
          <SliderInput id="leverageRecurYears" label="每幾年借回原額" value={basicParams.leverageRecurYears || 0} onChange={(v) => updateBasic("leverageRecurYears", v)} min={0} max={10} hardMax={BASIC_FIELD_RANGES.leverageRecurYears.max} step={1} unit="年" hint="0 代表不續借。設成 3，就是每 3 年把貸款借回原本的金額。" />

          {(basicParams.leverageAmount || 0) > 0 && (basicParams.leverageYears || 0) > 0 && (
            <div className="mt-5 p-3 rounded-lg text-sm font-medium flex flex-wrap gap-x-2 justify-between items-center bg-[var(--bg-info-soft)]" style={{ color: "var(--text-info)" }}>
              <span>💡 每月要還本金加利息：</span>
              <span className="text-base font-bold">約 {formatNumber(computedMonthlyLoan)} 元</span>
            </div>
          )}
        </InfoBox>
      )}
    </>
  );
}
