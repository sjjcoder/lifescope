"use client";

import React from "react";
import { BasicParams, CustomEvent } from "@/lib/calculator";
import {
  SectionHeader,
  SliderInput,
  SubSectionHeader,
  ToggleTrack,
  InfoBox,
  MoneyReading,
} from "./SimulatorInputs";
import LeverageBlock from "./LeverageBlock";
import { BASIC_PANEL_LABEL } from "@/lib/labels";

// 事件表單的小標籤（第、年、每年金額…）：≥ 15px、顏色用 --text-secondary（易讀標準：不用 opacity 淡化文字）
const fieldLabelClass = "text-xs shrink-0";
const fieldLabelStyle = { color: "var(--text-secondary)" } as const;

interface BasicTabProps {
  basicParams: BasicParams;
  updateBasic: <K extends keyof BasicParams>(key: K, val: BasicParams[K]) => void;
  isLeverageEnabled: boolean;
  setIsLeverageEnabled: (v: boolean) => void;
  computedMonthlyLoan: number;
}

export default function BasicTab({
  basicParams,
  updateBasic,
  isLeverageEnabled,
  setIsLeverageEnabled,
  computedMonthlyLoan,
}: BasicTabProps) {
  return (
    <>
      <SectionHeader
        icon="⚙"
        title={BASIC_PANEL_LABEL}
        colorHex="var(--accent-primary)"
        bgColorHex="var(--accent-primary-dim)"
      />
      <SliderInput
        id="monthlyIncome"
        label="月收入"
        value={basicParams.monthlyIncome}
        onChange={(v) => updateBasic("monthlyIncome", v)}
        min={0}
        max={2000000}
        step={5000}
        unit="元"
      />
      <SliderInput
        id="monthlyExpense"
        label="月支出"
        value={basicParams.monthlyExpense}
        onChange={(v) => updateBasic("monthlyExpense", v)}
        min={0}
        max={1000000}
        step={5000}
        unit="元"
      />
      <SliderInput
        id="monthlyInvestment"
        label="月投資額"
        value={basicParams.monthlyInvestment}
        onChange={(v) => updateBasic("monthlyInvestment", v)}
        min={0}
        max={1000000}
        step={5000}
        unit="元"
      />

      <LeverageBlock
        isLeverageEnabled={isLeverageEnabled}
        setIsLeverageEnabled={setIsLeverageEnabled}
        basicParams={basicParams}
        updateBasic={updateBasic}
        computedMonthlyLoan={computedMonthlyLoan}
      />

      {/* 進階：手續費與保險（state 名稱沿用 isBankerEnabled，避免舊劇本存檔讀不回來） */}
      <SubSectionHeader
        title="🏦 進階：手續費與保險"
        colorHex="var(--accent-warning)"
        checked={basicParams.isBankerEnabled || false}
        onChange={(v) => updateBasic("isBankerEnabled", v)}
        toggleColorClass="peer-checked:bg-amber-500"
      />

      {basicParams.isBankerEnabled && (
        <InfoBox colorHex="var(--accent-warning)" dashed>
          <SliderInput
            id="frictionRate"
            label="每年手續費、管理費與稅金"
            value={basicParams.frictionRate || 0}
            onChange={(v) => updateBasic("frictionRate", v)}
            min={0}
            max={3}
            step={0.1}
            unit="%"
            hint="買賣手續費、基金內扣的管理費和稅金，每年會吃掉一點報酬。指數化投資大約 0.3%～0.5%。"
          />

          <label className="flex items-center justify-between gap-3 min-h-11 py-2 border-t border-dashed border-amber-500/10 cursor-pointer">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={basicParams.isInsuranceEnabled || false}
              onChange={(e) => updateBasic("isInsuranceEnabled", e.target.checked)}
            />
            <div>
              <p className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>加入保險保障</p>
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>降低生病、失業等收入中斷的衝擊</p>
            </div>
            <ToggleTrack colorClass="peer-checked:bg-emerald-500" />
          </label>

          {basicParams.isInsuranceEnabled && (
            <SliderInput
              id="insurancePremium"
              label="每月壽險、醫療險保費"
              value={basicParams.insurancePremium || 1500}
              onChange={(v) => updateBasic("insurancePremium", v)}
              min={0}
              max={20000}
              step={500}
              unit="元"
              hint="保費每個月從投入的錢扣掉。遇到勾了「保險會理賠」的收入中斷事件，那段期間的損失由保險全額補回。"
            />
          )}
        </InfoBox>
      )}

      <SubSectionHeader
        title="🌟 人生大事（買車、生病等）"
        colorHex="#ec4899"
        checked={basicParams.isEventsEnabled || false}
        onChange={(v) => updateBasic("isEventsEnabled", v)}
        toggleColorClass="peer-checked:bg-pink-500"
      />

      {basicParams.isEventsEnabled && (
        <InfoBox colorHex="#ec4899" dashed>
          <div className="flex justify-end mb-3">
            <button
              onClick={() => {
                const newEvents: CustomEvent[] = [
                  ...(basicParams.customEvents || []),
                  { year: 5, name: "買車", amount: -800000, type: "one-time", duration: 1, isInsurable: false },
                ];
                updateBasic("customEvents", newEvents);
              }}
              type="button"
              className="min-h-11 px-4 rounded-lg text-sm font-semibold hover:bg-[var(--bg-hover)] border border-pink-500/40 hover:border-pink-500 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-500"
              style={{ color: "var(--text-pink)" }}
            >
              ＋ 新增事件
            </button>
          </div>

          {(basicParams.customEvents || []).length === 0 ? (
            <p className="text-sm text-center py-4" style={{ color: "var(--text-secondary)" }}>
              還沒有事件。可以加入一次性的收入或支出，或是好幾年的收入中斷。
            </p>
          ) : (
            <div className="space-y-4 mb-4">
              {(basicParams.customEvents || []).map((ev, i) => (
                <div
                  key={i}
                  id={`life-event-${ev.year}-${i}`}
                  className="flex flex-col gap-3 p-3 rounded-lg bg-[var(--bg-inset)] border border-pink-500/20 transition-all duration-300"
                >
                  {/* 第一行: 項目名稱、刪除按鈕 */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`事件 ${i + 1} 名稱`}
                      value={ev.name}
                      onChange={(e) => {
                        const newEvents = [...(basicParams.customEvents || [])];
                        newEvents[i].name = e.target.value;
                        updateBasic("customEvents", newEvents);
                      }}
                      className="input-field !py-1 !px-2 flex-1 min-w-0"
                      placeholder="事件名稱"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const newEvents = [...(basicParams.customEvents || [])];
                        newEvents.splice(i, 1);
                        updateBasic("customEvents", newEvents);
                      }}
                      aria-label={`刪除事件「${ev.name || `事件 ${i + 1}`}」`}
                      className="w-11 h-11 flex items-center justify-center rounded-lg text-lg hover:bg-[var(--bg-danger-soft)] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      style={{ color: "var(--text-danger)" }}
                    >
                      ✕
                    </button>
                  </div>

                  {/* 第二行: 年份、金額、事件類型、中斷年期與保險勾選 */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={fieldLabelClass} style={fieldLabelStyle}>第</span>
                      <input
                        type="number"
                        aria-label={`事件 ${i + 1} 發生在第幾年`}
                        value={ev.year}
                        onChange={(e) => {
                          const newEvents = [...(basicParams.customEvents || [])];
                          newEvents[i].year = Math.max(1, Number(e.target.value));
                          updateBasic("customEvents", newEvents);
                        }}
                        className="input-field !w-20 !py-1 !px-2 text-center"
                      />
                      <span className={fieldLabelClass} style={fieldLabelStyle}>年</span>
                    </div>
                    <div className="flex-1 min-w-[180px]">
                      <div className="flex items-center gap-1.5">
                        <span className={fieldLabelClass} style={fieldLabelStyle}>每年金額</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          aria-label={`事件 ${i + 1} 每年金額（正數為收入、負數為支出）`}
                          aria-describedby={`life-event-reading-${i}`}
                          value={ev.amount}
                          onChange={(e) => {
                            const newEvents = [...(basicParams.customEvents || [])];
                            newEvents[i].amount = Number(e.target.value);
                            updateBasic("customEvents", newEvents);
                          }}
                          className="input-field !py-1 !px-2 text-right font-medium flex-1 min-w-0"
                          style={{ color: ev.amount >= 0 ? "var(--text-success)" : "var(--text-danger)" }}
                          placeholder="正數收入、負數支出"
                        />
                      </div>
                      {/* 「= 負 80 萬元」：一眼看出位數對不對，也看得出是收入還是支出 */}
                      <MoneyReading id={`life-event-reading-${i}`} amount={ev.amount} className="text-right mt-1" />
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={fieldLabelClass} style={fieldLabelStyle}>類型</span>
                      <select
                        aria-label={`事件 ${i + 1} 類型`}
                        value={ev.type || "one-time"}
                        onChange={(e) => {
                          const newEvents = [...(basicParams.customEvents || [])];
                          const typeVal = e.target.value as "one-time" | "interruption";
                          newEvents[i].type = typeVal;
                          if (typeVal === "one-time") {
                            newEvents[i].duration = 1;
                            newEvents[i].isInsurable = false;
                          } else {
                            newEvents[i].duration = 3;
                            newEvents[i].isInsurable = true;
                          }
                          updateBasic("customEvents", newEvents);
                        }}
                        className="min-h-11 px-2 rounded-lg text-base border outline-none cursor-pointer focus-visible:border-[var(--accent-primary)]"
                        style={{ color: "var(--text-primary)", background: "var(--bg-secondary)", borderColor: "var(--border-chip)" }}
                      >
                        <option value="one-time">一次性收支</option>
                        <option value="interruption">收入中斷</option>
                      </select>
                    </div>

                    {(ev.type === "interruption") && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 w-full pt-2 border-t border-dashed border-pink-500/20 justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className={fieldLabelClass} style={fieldLabelStyle}>持續</span>
                          <input
                            type="number"
                            aria-label={`事件 ${i + 1} 持續幾年`}
                            value={ev.duration || 1}
                            onChange={(e) => {
                              const newEvents = [...(basicParams.customEvents || [])];
                              newEvents[i].duration = Math.max(1, Math.min(10, Number(e.target.value)));
                              updateBasic("customEvents", newEvents);
                            }}
                            className="input-field !w-16 !py-1 !px-1 text-center"
                            min={1}
                            max={10}
                          />
                          <span className={fieldLabelClass} style={fieldLabelStyle}>年</span>
                        </div>
                        <label className="flex items-center gap-2 min-h-11 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ev.isInsurable || false}
                            onChange={(e) => {
                              const newEvents = [...(basicParams.customEvents || [])];
                              newEvents[i].isInsurable = e.target.checked;
                              updateBasic("customEvents", newEvents);
                            }}
                            className="w-5 h-5 cursor-pointer accent-emerald-500"
                          />
                          <span className="text-sm select-none font-semibold" style={{ color: "var(--text-success)" }}>保險會理賠</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-sm leading-relaxed mt-2" style={{ color: "var(--text-secondary)" }}>
            💡 正數是多一筆錢（例如繼承），負數是大筆花費（例如買車）。會在那一年直接加減你的資產和投入本金。「收入中斷」會在持續的每一年都算一次。
          </p>
        </InfoBox>
      )}
    </>
  );
}
