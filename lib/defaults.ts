// 試算頁一打開時的預設數字（app/simulator/page.tsx 的初始 state），也是載入劇本時「缺欄位就用什麼」的依據。
//
// 放在純 TS 模組（不是頁面裡）的原因：lib/scenarios.ts 的 toLoaded*() 要用同一份預設值補齊舊劇本，
// tests/scenarios.test.ts 也要直接 import 它驗證。只用可抹除的 TypeScript 語法，`node --test` 可以直接載入。
// 整份凍結：頁面拿它當初始值時一律先複製（見 page.tsx），誰不小心直接改它會立刻出錯，而不是悄悄改到預設值。

import type { BasicParams, HousingParams } from "./calculator.ts";

export const DEFAULT_BASIC_PARAMS: Readonly<BasicParams> = Object.freeze({
  currentAssets: 500000,
  monthlyIncome: 50000,
  monthlyExpense: 30000,
  monthlyInvestment: 15000,
  annualReturn: 7,
  investmentYears: 30,
  inflationRate: 2,
  salaryGrowthRate: 3,
  leverageAmount: 0,
  leverageRate: 2.5,
  leverageYears: 7,
  leverageRecurYears: 0,
  isEventsEnabled: false,
  customEvents: Object.freeze([]) as unknown as BasicParams["customEvents"],
  frictionRate: 0.3,
  isInsuranceEnabled: false,
  insurancePremium: 1500,
  isBankerEnabled: false,
});

export const DEFAULT_HOUSING_PARAMS: Readonly<HousingParams> = Object.freeze({
  initialCapital: 5000000,
  housePrice: 15000000,
  downPaymentPercent: 20,
  loanRate: 2.1,
  loanYears: 30,
  monthlyRent: 18000,
  rentIncreaseRate: 2,
  investReturn: 7,
  maintenanceRate: 1,
  houseAppreciationRate: 2,
  yearsToCompare: 50,
  graceYears: 0,
});

/** 頁面初始 state 用：每次都是新的物件與新的事件陣列，不和凍結的預設值共用 */
export function newDefaultBasicParams(): BasicParams {
  return { ...DEFAULT_BASIC_PARAMS, customEvents: [] };
}

export function newDefaultHousingParams(): HousingParams {
  return { ...DEFAULT_HOUSING_PARAMS };
}
