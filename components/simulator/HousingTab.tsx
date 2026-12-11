"use client";

import React from "react";
import { HousingParams, calculateMonthlyMortgage, effectiveGraceYears } from "@/lib/calculator";
import { HOUSING_FIELD_RANGES } from "@/lib/defaults";
import { MAX_MONEY_INPUT } from "@/lib/money";
import {
  SectionHeader,
  SliderInput,
  SubSectionHeader,
  InfoBox,
  formatNumber,
} from "./SimulatorInputs";

interface HousingTabProps {
  housingParams: HousingParams;
  updateHousing: (key: keyof HousingParams, val: number) => void;
  computedMortgage: number;
}

export default function HousingTab({
  housingParams,
  updateHousing,
  computedMortgage,
}: HousingTabProps) {
  const { housePrice, downPaymentPercent, loanRate, loanYears, graceYears = 0 } = housingParams;
  const loanAmount = housePrice * (1 - downPaymentPercent / 100);
  const monthlyInterestOnly = Math.round(loanAmount * (loanRate / 100 / 12));
  // 試算實際用的寬限期（最多到貸款年限前一年），和右邊的結果用同一個數字
  const grace = effectiveGraceYears(loanYears, graceYears);
  const remainingYears = Math.max(1, loanYears - grace);
  const monthlyMortgageAfterGrace = Math.round(calculateMonthlyMortgage(loanAmount, loanRate, remainingYears));
  // 輸入的寬限期和試算用的不一樣時，說明試算用了幾年、為什麼（超過上限，或舊劇本存了小數）
  const graceNote =
    !(graceYears > 0) || grace === graceYears
      ? null
      : graceYears >= loanYears
        ? `寬限期最長只能到貸款年限的前一年，這裡用 ${grace} 年計算。`
        : `寬限期以整年計算，這裡用 ${grace} 年計算。`;

  return (
    <>
      <SectionHeader
        icon="🏠"
        title="資金與比較年數"
        colorHex="var(--accent-secondary)"
        bgColorHex="var(--accent-secondary-dim)"
      />
      <SliderInput
        id="initialCapital"
        label="初始總資金"
        value={housingParams.initialCapital}
        onChange={(v) => updateHousing("initialCapital", v)}
        min={1000000}
        max={150000000}
        hardMax={MAX_MONEY_INPUT}
        step={500000}
        unit="元"
        hint="租屋：全部拿去投資。買房：先付頭期款，剩下的拿去投資。"
      />
      <SliderInput
        id="yearsToCompare"
        label="比較年數"
        value={housingParams.yearsToCompare}
        onChange={(v) => updateHousing("yearsToCompare", v)}
        min={5}
        max={50}
        hardMax={HOUSING_FIELD_RANGES.yearsToCompare.max}
        step={5}
        unit="年"
      />
      <SliderInput
        id="investReturn"
        label="投資報酬率"
        value={housingParams.investReturn}
        onChange={(v) => updateHousing("investReturn", v)}
        min={0}
        max={15}
        hardMax={HOUSING_FIELD_RANGES.investReturn.max}
        step={0.5}
        unit="%"
        hint="沒用到的錢和每月省下的錢，拿去投資的預期報酬率。"
      />

      <SubSectionHeader title="買房的設定" colorHex="var(--accent-secondary)" />
      <SliderInput
        id="housePrice"
        label="預計購買總價"
        value={housingParams.housePrice}
        onChange={(v) => updateHousing("housePrice", v)}
        min={3000000}
        max={300000000}
        hardMax={MAX_MONEY_INPUT}
        step={1000000}
        unit="元"
      />
      <SliderInput
        id="downPaymentPercent"
        label="頭期款成數"
        value={housingParams.downPaymentPercent}
        onChange={(v) => updateHousing("downPaymentPercent", v)}
        min={10}
        max={50}
        hardMax={HOUSING_FIELD_RANGES.downPaymentPercent.max}
        step={5}
        unit="%"
      />
      <SliderInput
        id="loanRate"
        label="房貸利率"
        value={housingParams.loanRate}
        onChange={(v) => updateHousing("loanRate", v)}
        min={1}
        max={5}
        hardMax={HOUSING_FIELD_RANGES.loanRate.max}
        step={0.1}
        unit="%"
        hint="首購房貸地板價約 2.185% 起（2026 年，會隨央行利率變動）"
      />
      <SliderInput
        id="loanYears"
        label="貸款年限"
        value={housingParams.loanYears}
        onChange={(v) => updateHousing("loanYears", v)}
        min={10}
        max={40}
        hardMax={HOUSING_FIELD_RANGES.loanYears.max}
        step={5}
        unit="年"
      />
      <SliderInput
        id="graceYears"
        label="房貸寬限期"
        value={graceYears}
        onChange={(v) => updateHousing("graceYears", v)}
        min={0}
        max={Math.min(10, housingParams.loanYears - 5)}
        hardMax={HOUSING_FIELD_RANGES.graceYears.max}
        step={1}
        unit="年"
        hint="寬限期內只付利息、不還本金。期滿後，用剩下的年數每月固定還本金加利息。"
      />

      {grace > 0 ? (
        <InfoBox colorHex="#8b5cf6" dashed>
          <div className="text-sm space-y-1.5" style={{ color: "var(--text-secondary)" }}>
            <p className="font-semibold" style={{ color: "var(--text-violet)" }}>
              💡 有寬限期時，每月要付
            </p>
            <p className="flex flex-wrap justify-between items-center gap-x-2">
              <span>第 1～{grace} 年，只付利息：</span>
              <span className="font-bold text-base" style={{ color: "var(--text-primary)" }}>{formatNumber(monthlyInterestOnly)} 元</span>
            </p>
            <p className="flex flex-wrap justify-between items-center gap-x-2">
              <span>第 {grace + 1} 年起，本金加利息：</span>
              <span className="font-bold text-base" style={{ color: "var(--text-primary)" }}>{formatNumber(monthlyMortgageAfterGrace)} 元</span>
            </p>
            {graceNote && <p>{graceNote}</p>}
          </div>
        </InfoBox>
      ) : (
        <InfoBox colorHex="#8b5cf6" dashed>
          <p className="text-sm font-medium flex flex-wrap justify-between items-center gap-x-2" style={{ color: "var(--accent-secondary)" }}>
            <span>💡 每月房貸（本金加利息）</span>
            <span className="text-base font-bold">{formatNumber(computedMortgage)} 元</span>
          </p>
          {graceNote && <p className="text-sm mt-1.5" style={{ color: "var(--text-secondary)" }}>{graceNote}</p>}
        </InfoBox>
      )}

      <SliderInput
        id="houseAppreciationRate"
        label="房價年漲幅"
        value={housingParams.houseAppreciationRate}
        onChange={(v) => updateHousing("houseAppreciationRate", v)}
        min={-5}
        max={10}
        hardMax={HOUSING_FIELD_RANGES.houseAppreciationRate.max}
        step={0.5}
        unit="%"
        hint="保守一點的估法大約 2%～3%。"
      />
      <SliderInput
        id="maintenanceRate"
        label="年維護成本"
        value={housingParams.maintenanceRate}
        onChange={(v) => updateHousing("maintenanceRate", v)}
        min={0}
        max={3}
        hardMax={HOUSING_FIELD_RANGES.maintenanceRate.max}
        step={0.1}
        unit="%"
        hint="大約房價的 0.5%～1%，用來繳房屋稅、地價稅和修繕。"
      />

      <SubSectionHeader title="租屋的設定" colorHex="var(--accent-primary)" />
      <SliderInput
        id="monthlyRent"
        label="預計月租金"
        value={housingParams.monthlyRent}
        onChange={(v) => updateHousing("monthlyRent", v)}
        min={5000}
        max={500000}
        hardMax={MAX_MONEY_INPUT}
        step={5000}
        unit="元"
      />
      <SliderInput
        id="rentIncreaseRate"
        label="年租金漲幅"
        value={housingParams.rentIncreaseRate}
        onChange={(v) => updateHousing("rentIncreaseRate", v)}
        min={0}
        max={5}
        hardMax={HOUSING_FIELD_RANGES.rentIncreaseRate.max}
        step={0.5}
        unit="%"
      />
    </>
  );
}
