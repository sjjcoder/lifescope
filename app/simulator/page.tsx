"use client";

import { useState, useMemo, useCallback, useEffect, useRef, useSyncExternalStore, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import ProjectionChart from "@/components/charts/ProjectionChart";
import FanChart from "@/components/charts/FanChart";
import NextStepCard from "@/components/simulator/NextStepCard";
import CompareChart from "@/components/charts/CompareChart";
import {
  BasicParams,
  HousingParams,
  LifeStage,
  FAMILY_MULTIPLIERS,
  calculateProjection,
  calculateHousingCompare,
  calculateFIREAge,
  effectiveGraceYears,
  formatTWD,
  calculateMonthlyMortgage,
  calculateMonthlyLoanPayment,
  MCParams,
  MCResult,
} from "@/lib/calculator";
import type { MonteCarloRequest, MonteCarloResponse } from "@/lib/montecarlo";
import { MC_PATHS_SHOWN, summarizeMonteCarlo } from "@/lib/mcSummary";
import { FIRE_CARD_LABEL, MC_RUN_BUTTON_LABEL, SHARED_SETTINGS_LABEL, TAB_ICONS, TAB_LABELS } from "@/lib/labels";
import {
  getScenarios,
  getServerScenarios,
  subscribeScenarios,
  saveScenario,
  deleteScenario,
  cloneScenario,
  canSaveMore,
  Scenario,
} from "@/lib/scenarios";
import {
  CompactInput,
  StatCard,
  ExplainToggle,
} from "@/components/simulator/SimulatorInputs";
import BasicTab from "@/components/simulator/BasicTab";
import HousingTab from "@/components/simulator/HousingTab";
import MonteCarloTab, { CRISIS_SCENARIOS } from "@/components/simulator/MonteCarloTab";
import ScenarioManager, { type ScenarioMessage } from "@/components/simulator/ScenarioManager";
import { GoalPlannerInputs, GoalPlannerResults } from "@/components/simulator/GoalPlanner";



// 市場假設快捷鍵：一律以「資產類別」命名，**不得出現任何具名有價證券**（個股、ETF 代號或名稱）。
// 原因：《證券投資信託及顧問法》第 4 條將「對有價證券提供分析意見或推介建議並取得報酬」定義為證券投資顧問，
// 無照經營者可處 5 年以下有期徒刑併科 5,000 萬元以下罰金。實務見解特別點名「內置特定參數、
// 使用者無需自行設定即可得出結論的軟體」屬違法態樣。把標的名稱換成資產類別後，這些數字回歸
// 一般性的歷史市場統計（合法側：公開資訊與歷史數據），使用者仍可自行輸入任何數值。
// 這也與 /terms 的聲明一致 —— 該頁承諾本站「絕不提供任何特定金融商品之買賣建議、投資分析或推薦」。
// ⚠️ 本站刻意不收費、不放聯盟連結、不接受贊助（見 /terms 第 1 節），所以第 4 條的「取得報酬」要件目前不成立。
//    若日後改變這個政策，具名標的就會直接落入第 4 條射程。請勿改回具名標的，也請勿在重新評估前加入任何收益來源。
const MARKET_PRESETS = [
  { name: "美股大盤型", return: 10, vol: 15 },
  { name: "科技成長型", return: 13, vol: 20 },
  { name: "全球股市型", return: 8, vol: 14 },
  { name: "台股市值型", return: 9, vol: 16 },
  { name: "保守股債配置", return: 6, vol: 8 }
];

const STAGE_LABELS = ["🧒 年輕養成期", "👨‍👩‍👧 家庭壯年期", "🧓 退休空巢期"];

type TabId = "basic" | "goal" | "mc" | "housing";
const TAB_ORDER: TabId[] = ["basic", "goal", "mc", "housing"];

// 蒙地卡羅結果先驗證形狀再進 state：引擎改版或 Worker 回傳的內容不對時，不會在 render 期間 TypeError 白屏。
function isMCResult(value: unknown): value is MCResult {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  if (typeof r.successRate !== "number" || typeof r.medianEndingWealth !== "number") return false;
  if (!Array.isArray(r.percentilePaths) || r.percentilePaths.length === 0) return false;
  return r.percentilePaths.every((p) => {
    if (!p || typeof p !== "object") return false;
    const point = p as Record<string, unknown>;
    return ["year", "p90", "p75", "p50", "p25", "p10"].every((k) => Number.isFinite(point[k]));
  });
}

// 錯誤訊息＝發生什麼＋可以怎麼做（易讀標準 §3）
const MC_ERROR_INPUT = `有些數字超出可以計算的範圍。請檢查你輸入的數字，再按一次「${MC_RUN_BUTTON_LABEL}」。`;
const MC_ERROR_FAILED = `這次試算沒有完成。請重新整理頁面，再按一次「${MC_RUN_BUTTON_LABEL}」。`;

// 瀏覽器不支援 Web Worker、或 Worker 載入失敗時，改在主執行緒算（1,000 條路徑約數十毫秒，只會短暫卡一下）
async function simulateOnMainThread(request: MonteCarloRequest): Promise<MonteCarloResponse> {
  const { handleMonteCarloRequest } = await import("@/lib/montecarlo");
  return handleMonteCarloRequest(request);
}
const FAMILY_OPTIONS = [
  { value: 1, label: "👤 單身 (1人)" },
  { value: 2, label: "👥 兩人世界" },
  { value: 3, label: "👨‍👩‍👧 核心家庭 (3人)" },
  { value: 4, label: "👨‍👩‍👧‍👦 四口之家" },
  { value: 5, label: "🏡 大家庭 (5人)" },
  { value: 6, label: "🏡 三代同堂 (6人+)" },
];


function SimulatorContent() {
  const searchParams = useSearchParams();
  const tabFromParam = (v: string | null): TabId =>
    v === "housing" || v === "mc" || v === "goal" ? v : "basic";
  const [activeTab, setActiveTab] = useState<TabId>(() => tabFromParam(searchParams.get("tab")));

  // 網址的 ?tab= 變了（例如從頁尾或導覽列連進來）就切到那個分頁。
  // 在 render 時比對上一次的 searchParams，而不是用 useEffect 再 setState 一次（少一輪重繪，也符合 react-hooks 規則）。
  const [tabSearchParams, setTabSearchParams] = useState(searchParams);
  if (searchParams !== tabSearchParams) {
    setTabSearchParams(searchParams);
    setActiveTab(tabFromParam(searchParams.get("tab")));
  }

  // 用分頁列（點或方向鍵）換分頁時，網址的 ?tab= 也要跟著換。曾經的問題：只換畫面不換網址，網址停在舊分頁；
  // 之後點頁尾連回那個舊網址，Next.js 認為網址沒變，useSearchParams 回傳同一個物件，分頁不會切、畫面也不會捲，點了像沒反應。
  // 用 history.replaceState（Next 16 文件「Native History API」）：不重新載入、不多一筆「上一頁」，useSearchParams 會跟著更新。
  // 這種分頁列自己改的網址不捲動（使用者正看著分頁列），所以先記下改成的 query，下面的 effect 看到同一份就跳過。
  const tabButtonQuery = useRef<string | null>(null);
  const selectTab = (id: TabId) => {
    setActiveTab(id);
    const params = new URLSearchParams(window.location.search);
    if (id === "basic") params.delete("tab"); // 和頁尾的「複利試算」連結（/simulator）同一個網址
    else params.set("tab", id);
    const query = params.toString();
    if (query === window.location.search.replace(/^\?/, "")) return;
    tabButtonQuery.current = query;
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  };

  // 頁尾的分頁連結（試算頁本身也有頁尾）用 Link，只換 ?tab=：同一頁不會重新載入，輸入的數字才留得住，
  // 但 Next.js 也不會自己捲動（實測停在頁尾）。所以分頁因網址換掉後，把畫面帶回最上面、焦點移到選中的分頁，
  // 使用者才看得到換了什麼。用 ref 記住處理過的那一份 searchParams：剛載入時不捲，React 開發模式重跑 effect 也不會重捲。
  const scrolledForParams = useRef(searchParams);
  useEffect(() => {
    if (scrolledForParams.current === tabSearchParams) return;
    scrolledForParams.current = tabSearchParams;
    const fromTabButton = tabButtonQuery.current === tabSearchParams.toString();
    tabButtonQuery.current = null;
    if (fromTabButton) return;
    document.getElementById(`tab-${activeTab}`)?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [tabSearchParams, activeTab]);

  // 連到「現在這個網址」的連結（例如正在看買房分頁時，點頁尾的「買房 vs 投資」）：網址沒變，Next.js 不會給新的
  // searchParams，上面的 effect 不會跑，點了像沒反應。這種點擊在這裡接住，一樣帶回最上面、焦點移到選中的分頁。
  // 網址不同的連結不管（點擊當下 location 還是舊的），交給上面的 effect。
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || (link.target !== "" && link.target !== "_self")) return;
      const url = new URL(link.href);
      const here = window.location;
      if (url.origin !== here.origin || url.pathname !== here.pathname || url.search !== here.search || url.hash !== "") return;
      document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // 分頁列的方向鍵導覽（WAI-ARIA tabs pattern）
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = TAB_ORDER.indexOf(activeTab);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (idx + 1) % TAB_ORDER.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TAB_ORDER.length - 1;
    if (next === null) return;
    e.preventDefault();
    selectTab(TAB_ORDER[next]);
    document.getElementById(`tab-${TAB_ORDER[next]}`)?.focus();
  };

  // 存在這台裝置瀏覽器裡的劇本：伺服器端與第一次 hydration 用空清單，之後讀 localStorage；
  // 儲存、刪除或其他分頁改動時自動更新。
  const scenarios = useSyncExternalStore(subscribeScenarios, getScenarios, getServerScenarios);
  const [saveName, setSaveName] = useState("");
  const [saveMessage, setSaveMessage] = useState<ScenarioMessage | null>(null);
  // 成功訊息 2 秒後自動收掉。換新訊息時先取消上一個還沒到時間的計時器：
  // 曾經的問題：存好後馬上又刪除失敗，舊的計時器到點把失敗訊息一起清掉，使用者來不及看。
  const saveMessageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSaveMessage = useCallback((text: string, tone: ScenarioMessage["tone"]) => {
    if (saveMessageTimer.current !== null) clearTimeout(saveMessageTimer.current);
    saveMessageTimer.current = null;
    setSaveMessage({ text, tone });
    if (tone === "success") {
      saveMessageTimer.current = setTimeout(() => {
        saveMessageTimer.current = null;
        setSaveMessage(null);
      }, 2000);
    }
  }, []);
  useEffect(() => () => {
    if (saveMessageTimer.current !== null) clearTimeout(saveMessageTimer.current);
  }, []);

  // Goal Planner (目標回推) targets
  const [targetAssets, setTargetAssets] = useState(30000000); // 預設 3,000 萬
  const [targetYears, setTargetYears] = useState(20); // 預設 20 年

  // Basic params
  const [basicParams, setBasicParams] = useState<BasicParams>({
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
    customEvents: [],
    frictionRate: 0.3,
    isInsuranceEnabled: false,
    insurancePremium: 1500,
    isBankerEnabled: false,
  });

  const [isLeverageEnabled, setIsLeverageEnabled] = useState(false);

  // Life stages (global)
  const [lifeStages, setLifeStages] = useState<LifeStage[]>([
    { endYear: 10, familySize: 1 },
    { endYear: 30, familySize: 3 },
    { endYear: 50, familySize: 2 },
  ]);

  // Housing params
  const [housingParams, setHousingParams] = useState<HousingParams>({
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

  const [mcParams, setMcParams] = useState<MCParams>({
    phase: "accumulation",
    volatility: 15,
    isScenarioEnabled: false,
    scenarioId: "custom",
    blackSwanYear: 5, // 滑桿最小值是 1；若為 0 會讓劇本靜默不生效
    blackSwanDrop: 30,
    isJumpEnabled: false,
    jumpProbability: 5,
    jumpImpact: 20,
    isDynamic: false,
    dynamicRatio: 20,
  });
  const [mcResult, setMcResult] = useState<MCResult | null>(null);
  // 按下試算當時選的階段：結果摘要的說法跟著「那一次」走，不跟著之後又切換的按鈕
  const [mcResultPhase, setMcResultPhase] = useState<MCParams["phase"]>("accumulation");
  const [isLoadingMC, setIsLoadingMC] = useState(false);
  const [mcError, setMcError] = useState("");
  // 記住上次成功模擬時的輸入快照；任何會影響結果的參數一變動就與快照不同 → 結果過期，結果區顯示重新執行提示
  const [mcResultInputsKey, setMcResultInputsKey] = useState<string | null>(null);
  const mcInputsKey = JSON.stringify({ mcParams, basicParams, lifeStages, isLeverageEnabled });
  const isMcStale = mcResult !== null && mcResultInputsKey !== mcInputsKey;

  const updateMC = useCallback(<K extends keyof MCParams>(key: K, val: MCParams[K]) => {
    setMcParams((p) => ({ ...p, [key]: val }));
  }, []);


  // 蒙地卡羅在 Web Worker 裡算（lib/montecarlo.worker.ts），參數不會離開使用者的裝置，畫面也不會卡住。
  // 同一個 Worker 重複使用；離開頁面時關掉。
  const mcWorkerRef = useRef<Worker | null>(null);
  const mcRequestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      mcWorkerRef.current?.terminate();
      mcWorkerRef.current = null;
    };
  }, []);

  const simulateMonteCarlo = (payload: Record<string, unknown>): Promise<MonteCarloResponse> => {
    const request: MonteCarloRequest = { id: ++mcRequestIdRef.current, payload };
    if (typeof Worker === "undefined") return simulateOnMainThread(request);

    let worker = mcWorkerRef.current;
    if (!worker) {
      try {
        worker = new Worker(new URL("../../lib/montecarlo.worker.ts", import.meta.url), { type: "module" });
      } catch {
        return simulateOnMainThread(request);
      }
      mcWorkerRef.current = worker;
    }
    const activeWorker = worker;

    return new Promise<MonteCarloResponse>((resolve) => {
      const cleanup = () => {
        activeWorker.removeEventListener("message", onMessage);
        activeWorker.removeEventListener("error", onError);
      };
      const onMessage = (event: MessageEvent<MonteCarloResponse>) => {
        if (event.data?.id !== request.id) return; // 舊請求的回覆，忽略
        cleanup();
        resolve(event.data);
      };
      const onError = (event: ErrorEvent) => {
        // Worker 載入失敗或當掉：丟掉它（下次再建新的），這次改在主執行緒算
        event.preventDefault();
        console.warn("Monte Carlo worker failed; running on the main thread instead.", event.message);
        cleanup();
        activeWorker.terminate();
        if (mcWorkerRef.current === activeWorker) mcWorkerRef.current = null;
        resolve(simulateOnMainThread(request));
      };
      activeWorker.addEventListener("message", onMessage);
      activeWorker.addEventListener("error", onError);
      activeWorker.postMessage(request);
    });
  };

  const runMonteCarlo = async () => {
    setIsLoadingMC(true);
    setMcError("");
    try {
      let scenarioEvents: { year: number, drop: number }[] = [];
      if (mcParams.isScenarioEnabled && mcParams.scenarioId !== "none") {
        const activeScenario = CRISIS_SCENARIOS.find(s => s.id === mcParams.scenarioId);
        const startYear = mcParams.blackSwanYear;

        scenarioEvents = activeScenario?.id === "custom"
          ? (startYear > 0 ? [{ year: startYear, drop: mcParams.blackSwanDrop }] : [])
          : (startYear > 0 ? (activeScenario?.events.map(ev => ({ year: startYear + ev.year, drop: ev.drop })) || []) : []);
        // 落在模擬期之外的事件直接丟掉，不送進試算引擎（lib/montecarlo.ts 的 buildCrashMap 也會忽略它們，不會夾到最後一年）
        scenarioEvents = scenarioEvents.filter(ev => ev.year >= 1 && ev.year <= basicParams.investmentYears);
      }

      // 與複利試算同一套假設：理專模式下報酬率扣摩擦損耗、保費逐月扣款
      const frictionAdjustedReturn = basicParams.isBankerEnabled
        ? Math.max(0, basicParams.annualReturn - (basicParams.frictionRate ?? 0))
        : basicParams.annualReturn;
      const monthlyInsurance = basicParams.isBankerEnabled && basicParams.isInsuranceEnabled
        ? (basicParams.insurancePremium ?? 0)
        : 0;

      const payload = {
        initialAssets: basicParams.currentAssets,
        monthlyContribution: mcParams.phase === "accumulation" ? basicParams.monthlyInvestment : 0,
        monthlyWithdrawal: mcParams.phase === "decumulation" ? basicParams.monthlyExpense : 0,
        monthlyInsurance,
        years: basicParams.investmentYears,
        expectedReturn: frictionAdjustedReturn,
        volatility: mcParams.volatility,
        inflationMean: basicParams.inflationRate,
        blackSwanEvents: scenarioEvents,
        jumpProbability: mcParams.isJumpEnabled ? mcParams.jumpProbability : 0,
        jumpImpact: mcParams.jumpImpact,
        isDynamic: mcParams.isDynamic,
        dynamicRatio: mcParams.dynamicRatio,
        lifeStages: lifeStages,
        salaryGrowthRate: basicParams.salaryGrowthRate,
        leverageAmount: isLeverageEnabled ? (basicParams.leverageAmount || 0) : 0,
        leverageRate: isLeverageEnabled ? (basicParams.leverageRate || 0) : 0,
        leverageYears: isLeverageEnabled ? (basicParams.leverageYears || 0) : 0,
        leverageRecurYears: isLeverageEnabled ? (basicParams.leverageRecurYears || 0) : 0,
      };

      const response = await simulateMonteCarlo(payload);
      if (!response.ok) {
        setMcError(response.reason === "input" ? MC_ERROR_INPUT : MC_ERROR_FAILED);
        return;
      }
      if (!isMCResult(response.result)) throw new Error("Unexpected result shape");
      setMcResult(response.result);
      setMcResultPhase(mcParams.phase);
      setMcResultInputsKey(mcInputsKey);
    } catch {
      setMcError(MC_ERROR_FAILED);
    } finally {
      setIsLoadingMC(false);
    }
  };

  const updateBasic = useCallback(<K extends keyof BasicParams>(key: K, val: BasicParams[K]) => {
    setBasicParams((p) => ({ ...p, [key]: val }));
  }, []);

  const updateHousing = useCallback((key: keyof HousingParams, val: number) => {
    setHousingParams((p) => ({ ...p, [key]: val }));
  }, []);

  // Compute results
  const projectionData = useMemo(() => calculateProjection(basicParams), [basicParams]);
  const housingData = useMemo(() => calculateHousingCompare(housingParams), [housingParams]);
  const fireYears = useMemo(() => calculateFIREAge(basicParams, lifeStages), [basicParams, lifeStages]);

  const computedMonthlyLoan = useMemo(() => {
    return Math.round(calculateMonthlyLoanPayment(basicParams.leverageAmount || 0, basicParams.leverageRate || 0, basicParams.leverageYears || 0));
  }, [basicParams.leverageAmount, basicParams.leverageRate, basicParams.leverageYears]);

  const computedMortgage = useMemo(() => {
    const downPayment = housingParams.housePrice * (housingParams.downPaymentPercent / 100);
    const loanAmount = housingParams.housePrice - downPayment;
    return Math.round(calculateMonthlyMortgage(loanAmount, housingParams.loanRate, housingParams.loanYears));
  }, [housingParams.housePrice, housingParams.downPaymentPercent, housingParams.loanRate, housingParams.loanYears]);

  // 有寬限期時，StatCard 顯示寬限期後的本息攤還（與左側試算卡一致；寬限期用試算實際採用的年數）
  const housingGraceYears = effectiveGraceYears(housingParams.loanYears, housingParams.graceYears);
  const displayMortgage = useMemo(() => {
    const graceYears = housingGraceYears;
    if (graceYears <= 0) return computedMortgage;
    const loanAmount = housingParams.housePrice * (1 - housingParams.downPaymentPercent / 100);
    const remainingYears = Math.max(1, housingParams.loanYears - graceYears);
    return Math.round(calculateMonthlyMortgage(loanAmount, housingParams.loanRate, remainingYears));
  }, [computedMortgage, housingGraceYears, housingParams.housePrice, housingParams.downPaymentPercent, housingParams.loanRate, housingParams.loanYears]);

  const finalAssets = projectionData[projectionData.length - 1]?.assets || 0;
  const finalPortfolio = projectionData[projectionData.length - 1]?.portfolioValue || 0;
  const finalLoan = projectionData[projectionData.length - 1]?.loanBalance || 0;
  const totalInvested = projectionData[projectionData.length - 1]?.invested || 0;
  const totalReturns = projectionData[projectionData.length - 1]?.returns || 0;
  const monthlyPassiveIncome = finalAssets * 0.04 / 12;

  const housingFinal = housingData[housingData.length - 1];
  const housingDiff = housingFinal ? housingFinal.rentNetWorth - housingFinal.buyNetWorth : 0;

  // 1,000 種未來試算：用「結果本身」的最後一年與當時的階段寫白話摘要（參數改過、結果過期時也不會對不上）
  const mcLast = mcResult ? mcResult.percentilePaths[mcResult.percentilePaths.length - 1] : null;
  const mcSummary = mcResult && mcLast
    ? summarizeMonteCarlo({
        successRate: mcResult.successRate,
        numSimulations: MC_PATHS_SHOWN,
        years: mcLast.year,
        phase: mcResultPhase,
        medianEnding: mcLast.p50,
        badLuckEnding: mcLast.p10,
      })
    : null;

  const handleSave = () => {
    if (!saveName.trim()) {
      showSaveMessage("還沒有劇本名稱。請先在框裡輸入名稱，再按「存檔」。", "error");
      return;
    }
    if (!canSaveMore()) {
      showSaveMessage("最多只能存 3 組劇本。請先刪除一組，再按「存檔」。", "error");
      return;
    }
    const result = saveScenario({
      name: saveName.trim(),
      params: basicParams,
      housingParams,
      mcParams,
      lifeStages,
    });
    if (result.ok) {
      setSaveName("");
      showSaveMessage("✅ 已儲存！", "success");
    } else if (result.reason === "limit") {
      showSaveMessage("最多只能存 3 組劇本。請先刪除一組，再按「存檔」。", "error");
    } else {
      // 瀏覽器封鎖網站資料時寫不進去：名稱留在框裡，使用者改好設定可以直接再按一次
      showSaveMessage("沒有存成功：這個瀏覽器不讓網站存資料。請到瀏覽器設定允許這個網站儲存資料，再按一次「存檔」。", "error");
    }
  };

  const handleLoad = (saved: Scenario) => {
    // 先複製一份：存檔清單只能拿來顯示，畫面的 state 不能和它共用物件（改人生事件時才不會連存檔一起改到）
    const scenario = cloneScenario(saved);
    setBasicParams({
      frictionRate: 0.3,
      isInsuranceEnabled: false,
      insurancePremium: 1500,
      isBankerEnabled: false,
      ...scenario.params,
    });
    if (scenario.housingParams) {
      setHousingParams({
        graceYears: 0,
        ...scenario.housingParams,
      });
    }
    if (scenario.mcParams) {
      setMcParams((prev) => ({
        ...prev,
        ...scenario.mcParams,
        isJumpEnabled: scenario.mcParams?.isJumpEnabled || false,
        isScenarioEnabled: scenario.mcParams?.isScenarioEnabled || false,
        blackSwanYear: Math.max(1, scenario.mcParams?.blackSwanYear || 1), // 舊劇本可能存了 0
      }));
    }
    if (Array.isArray(scenario.lifeStages) && scenario.lifeStages.length === 3) {
      setLifeStages(scenario.lifeStages);
    }
    setIsLeverageEnabled((scenario.params.leverageAmount || 0) > 0);
    showSaveMessage(`✅ 已載入「${scenario.name}」`, "success");
  };


  const handleDelete = (id: string) => {
    // 回傳 false 但劇本還在清單上＝瀏覽器不讓網站寫入（劇本已經不在，例如別的分頁刪掉了，就不用提示）
    if (!deleteScenario(id) && getScenarios().some((s) => s.id === id)) {
      showSaveMessage("沒有刪除成功：這個瀏覽器不讓網站改資料。請到瀏覽器設定允許這個網站儲存資料，再試一次。", "error");
    }
  };

  const handleEventClick = useCallback((year: number, index: number) => {
    const element = document.getElementById(`life-event-${year}-${index}`);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("highlight-blink");
      setTimeout(() => {
        element.classList.remove("highlight-blink");
      }, 3000);
    }
  }, []);


  return (
    <>
      <Navbar hideStartButton />
      <main className="flex-1 pt-20 pb-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          {/* Header */}
          <div className="mb-6">
            <h1 className="text-3xl sm:text-4xl font-bold mb-3">
              財務<span style={{ color: "var(--accent-primary)" }}>沙盤推演</span>
            </h1>
            <p className="text-base" style={{ color: "var(--text-secondary)" }}>
              拉動滑桿，馬上看到你的錢未來會怎麼變。所有試算都在你的瀏覽器裡完成，資料不會上傳。
            </p>
          </div>

          {/* Tabs — kept above any content that changes size per tab, so the nav row itself never jumps when switching.
              手機上排成 2×2，不用左右捲動也看得到四個分頁；md 以上排成一列 */}
          <div
            role="tablist"
            aria-label="試算種類"
            onKeyDown={onTabKeyDown}
            className="grid grid-cols-2 md:flex gap-2 mb-6 p-1 rounded-xl md:w-fit max-w-full no-print"
            style={{ background: "var(--bg-secondary)" }}
          >
            {TAB_ORDER.map((id) => (
              <button
                key={id}
                id={`tab-${id}`}
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                className={`tab-button text-center md:whitespace-nowrap ${activeTab === id ? "active" : ""}`}
                onClick={() => selectTab(id)}
              >
                <span aria-hidden="true">{TAB_ICONS[id]}</span> {TAB_LABELS[id]}
              </button>
            ))}
          </div>

          {/* === Global Config Band (basic/mc/goal only — housing uses its own independent params) === */}
          {activeTab !== "housing" && (
            <div className="glass-card p-5 mb-6 relative overflow-hidden" style={{ border: "1px solid var(--accent-primary-dim)" }}>
              <div className="flex flex-col gap-3 mb-5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <h2 className="text-base font-bold flex items-center gap-2" style={{ color: "var(--accent-primary)" }}>
                    <span className="w-1.5 h-4 rounded-full bg-blue-500" aria-hidden="true" />
                    {SHARED_SETTINGS_LABEL}
                  </h2>
                  <span className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    （「{TAB_LABELS.basic}」「{TAB_LABELS.goal}」「{TAB_LABELS.mc}」都會用到）
                  </span>
                </div>

                {/* 市場假設快捷鍵（資產類別，非具名標的 —— 見 MARKET_PRESETS 上方註解） */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium mr-1 basis-full sm:basis-auto" style={{ color: "var(--text-secondary)" }}>
                    一鍵帶入市場假設<span className="font-normal" style={{ color: "var(--text-muted)" }}>（各類資產的歷史統計，帶入後可以自己改）</span>：
                  </span>
                  {MARKET_PRESETS.map((preset) => {
                    const isSelected = basicParams.annualReturn === preset.return && mcParams.volatility === preset.vol;
                    return (
                    <button
                      key={preset.name}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        updateBasic("annualReturn", preset.return);
                        updateMC("volatility", preset.vol);
                      }}
                      className={`chip-size rounded-full border transition-all cursor-pointer active:scale-95 ${isSelected ? "" : "chip-button"}`}
                      style={isSelected ? {
                        borderColor: "var(--accent-primary)",
                        background: "var(--accent-primary-dim)",
                        color: "var(--accent-primary)",
                        fontWeight: 600,
                      } : undefined}
                    >
                      {preset.name}
                    </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-4">
                <CompactInput label="現有資產" value={basicParams.currentAssets} onChange={(v) => updateBasic("currentAssets", v)} unit="元" step={100000} min={0} max={150000000}
                  explain="現在已經有的存款和投資，加起來的總額。" />
                <CompactInput label="計畫年數" value={basicParams.investmentYears} onChange={(v) => updateBasic("investmentYears", v)} unit="年" step={1} min={1} max={50}
                  explain="要往後算幾年。例如 30，就是看 30 年後的情況。" />
                <CompactInput label="年化報酬率" value={basicParams.annualReturn} onChange={(v) => updateBasic("annualReturn", v)} unit="%" step={0.5} min={0} max={20}
                  explain="投資平均每年賺幾 %。例如 7%：100 萬放一年，平均變成 107 萬。這是假設，不是保證。" />
                <CompactInput label="通膨率" value={basicParams.inflationRate} onChange={(v) => updateBasic("inflationRate", v)} unit="%" step={0.5} min={0} max={10}
                  explain="物價每年漲幾 %。物價漲了，同樣的錢能買的東西就變少。" />
                <CompactInput label="年調薪幅度" value={basicParams.salaryGrowthRate} onChange={(v) => updateBasic("salaryGrowthRate", v)} unit="%" step={0.5} min={0} max={10}
                  explain="薪水每年調高幾 %。每月投資的金額也會跟著一起增加。" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* ===== Left Panel: Tab-Specific Controls ===== */}
            <div className="lg:col-span-4">
              {/* 短視窗時面板可自行捲動，避免 sticky 把底部滑桿卡在畫面外 */}
              <div className="glass-card p-6 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
                {activeTab === "basic" && (
                  <BasicTab
                    basicParams={basicParams}
                    updateBasic={updateBasic}
                    isLeverageEnabled={isLeverageEnabled}
                    setIsLeverageEnabled={setIsLeverageEnabled}
                    computedMonthlyLoan={computedMonthlyLoan}
                  />
                )}

                {activeTab === "housing" && (
                  <HousingTab
                    housingParams={housingParams}
                    updateHousing={updateHousing}
                    computedMortgage={computedMortgage}
                  />
                )}

                {activeTab === "mc" && (
                  <MonteCarloTab
                    mcParams={mcParams}
                    updateMC={updateMC}
                    basicParams={basicParams}
                    updateBasic={updateBasic}
                    isLeverageEnabled={isLeverageEnabled}
                    setIsLeverageEnabled={setIsLeverageEnabled}
                    computedMonthlyLoan={computedMonthlyLoan}
                    runMonteCarlo={runMonteCarlo}
                    isLoadingMC={isLoadingMC}
                  />
                )}

                {activeTab === "goal" && (
                  <GoalPlannerInputs
                    targetAssets={targetAssets}
                    setTargetAssets={setTargetAssets}
                    targetYears={targetYears}
                    setTargetYears={setTargetYears}
                    basicParams={basicParams}
                    updateBasic={updateBasic}
                  />
                )}

                {(activeTab === "basic" || activeTab === "housing") && (
                  <ScenarioManager
                    scenarios={scenarios}
                    saveName={saveName}
                    setSaveName={setSaveName}
                    handleSave={handleSave}
                    handleLoad={handleLoad}
                    handleDelete={handleDelete}
                    saveMessage={saveMessage}
                  />
                )}
              </div>
            </div>

            {/* ===== Right Panel: Results ===== */}
            <div className="lg:col-span-8 space-y-6" role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>

              {/* === Life Path Panel (basic + mc only) === */}
              {(activeTab === "basic" || activeTab === "mc") && (
                <div className="glass-card p-5">
                  <h3 className="text-base font-semibold mb-1 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                    <span className="w-1.5 h-4 rounded-full bg-violet-500" aria-hidden="true" />
                    👪 家庭人數變化
                  </h3>
                  <p className="text-sm mb-4" style={{ color: "var(--text-secondary)" }}>
                    設定每個階段家裡有幾個人，生活費會跟著調整。人多會多花，但不是照人數加倍。
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {lifeStages.map((stage, i) => (
                      <div key={i} className="p-4 rounded-xl flex flex-col gap-3" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-subtle)" }}>
                        <div className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>{STAGE_LABELS[i]}</div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm shrink-0" style={{ color: "var(--text-secondary)" }}>到第</span>
                          <input
                            type="number"
                            aria-label={`${STAGE_LABELS[i]} 持續到第幾年`}
                            value={stage.endYear}
                            onChange={(e) => { const v = [...lifeStages]; v[i] = {...v[i], endYear: Math.max(1, Math.min(50, Number(e.target.value)))}; setLifeStages(v); }}
                            className="input-field !w-20 !py-1 !px-2 text-center"
                            min={1} max={50}
                          />
                          <span className="text-sm shrink-0" style={{ color: "var(--text-secondary)" }}>年</span>
                        </div>
                        <select
                          aria-label={`${STAGE_LABELS[i]} 家裡幾個人`}
                          value={stage.familySize}
                          onChange={(e) => { const v = [...lifeStages]; v[i] = {...v[i], familySize: Number(e.target.value)}; setLifeStages(v); }}
                          className="w-full min-h-11 px-2 rounded-lg border text-base"
                          style={{ background: "var(--bg-primary)", borderColor: "var(--border-chip)", color: "var(--text-primary)" }}
                        >
                          {FAMILY_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                        </select>
                        <div className="text-sm" style={{ color: "var(--text-secondary)" }}>
                          生活費是一個人的 <span className="font-semibold" style={{ color: "var(--accent-primary)" }}>{FAMILY_MULTIPLIERS[stage.familySize]} 倍</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* === Tab-specific Results === */}
              {activeTab === "basic" ? (
                <>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                    <StatCard
                      label="最後的淨資產"
                      value={formatTWD(finalAssets)}
                      sub={`${basicParams.investmentYears} 年後（帳面金額）`}
                      color="var(--accent-primary)"
                    />
                    <StatCard
                      label="最後的投資市值"
                      value={formatTWD(finalPortfolio)}
                      sub={finalLoan > 0 ? `含還沒還的貸款 ${formatTWD(finalLoan)}` : "投資帳戶的總值"}
                      color="var(--accent-secondary)"
                    />
                    <StatCard label="投資賺到的錢" value={formatTWD(totalReturns)} sub={`是投入本金的 ${totalInvested > 0 ? ((totalReturns / totalInvested) * 100).toFixed(0) : 0}%`} color="var(--accent-success)" />
                    <StatCard label="每月可領（4% 法則）" value={formatTWD(monthlyPassiveIncome)} sub="最後的帳面淨資產 × 4% ÷ 12" color="var(--accent-secondary)" />
                  </div>

                  {basicParams.monthlyExpense <= 0 ? (
                    // 沒有支出時「淨資產 × 4% ≥ 支出」永遠成立，算出來的「現在就可以」沒有意義
                    <div className="glass-card p-5 flex items-center gap-4">
                      <div className="w-14 h-14 shrink-0 rounded-2xl flex items-center justify-center text-2xl" style={{ background: "var(--accent-primary-dim)" }} aria-hidden="true">✏️</div>
                      <div>
                        <p className="text-base" style={{ color: "var(--text-primary)" }}>月支出是 0 元，還不能估算何時可以財務自由。</p>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>請先填上「月支出」，大約每個月花多少錢就好。</p>
                      </div>
                    </div>
                  ) : fireYears !== null ? (
                    <div className="glass-card p-5 flex items-center gap-4">
                      <div className="w-14 h-14 shrink-0 rounded-2xl flex items-center justify-center text-2xl animate-float" style={{ background: "var(--accent-primary-dim)" }} aria-hidden="true">🔥</div>
                      <div>
                        <p className="text-base" style={{ color: "var(--text-secondary)" }}>{FIRE_CARD_LABEL}</p>
                        {fireYears === 0 ? (
                          <>
                            <p className="text-3xl font-bold my-1" style={{ color: "var(--accent-primary)" }}>現在就可以</p>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>現在每年領出資產的 4%，就夠付今年的生活費（4% 法則）。</p>
                          </>
                        ) : (
                          <>
                            <p className="text-3xl font-bold my-1"><span style={{ color: "var(--accent-primary)" }}>{fireYears}</span> 年後</p>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>到時每年領出資產的 4%，就夠付當年的生活費（4% 法則）。</p>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="glass-card p-5 flex items-center gap-4">
                      <div className="w-14 h-14 shrink-0 rounded-2xl flex items-center justify-center text-2xl" style={{ background: "rgba(239, 68, 68, 0.15)" }} aria-hidden="true">⚠️</div>
                      <div>
                        <p className="text-base" style={{ color: "var(--text-primary)" }}>照目前的數字，100 年內還無法財務自由。</p>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>可以試著調整月投資額或月支出，看看差多少。</p>
                      </div>
                    </div>
                  )}

                  <div className="glass-card p-5">
                    <h3 className="font-semibold text-base mb-4" style={{ color: "var(--text-secondary)" }}>資產成長曲線</h3>
                    <ProjectionChart
                      data={projectionData}
                      events={basicParams.isEventsEnabled ? basicParams.customEvents : []}
                      onEventClick={handleEventClick}
                    />
                  </div>

                  <div className="glass-card p-5">
                    <h3 className="font-semibold text-base mb-3" style={{ color: "var(--text-primary)" }}>📋 圖上每條線是什麼</h3>
                    <ul className="space-y-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                      {isLeverageEnabled && (
                        <li>• <b style={{ color: "var(--text-primary)" }}>投資帳戶總市值</b>：帳戶裡全部的錢，包含借來投資的錢。還沒扣掉要還的貸款。</li>
                      )}
                      <li>• <b style={{ color: "var(--text-primary)" }}>帳面淨資產</b>：{isLeverageEnabled ? "投資帳戶總市值扣掉還沒還的貸款" : "投資帳戶的市值"}，也就是那一年帳面上的金額（還沒扣通膨）。</li>
                      <li>• <b style={{ color: "var(--text-primary)" }}>換算成今天的購買力</b>：把帳面淨資產扣掉通膨，看看等於今天的多少錢。</li>
                      <li>• <b style={{ color: "var(--text-primary)" }}>投入本金</b>：自己一路放進去的錢加起來（不含借的錢），用來對照賺了多少。</li>
                      <li>• 年數越長，物價漲越多，「帳面淨資產」和「換算成今天的購買力」兩條線會差越多。</li>
                    </ul>
                  </div>
                </>
              ) : activeTab === "housing" ? (
                <>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                    <StatCard label="租屋的淨資產" value={formatTWD(housingFinal?.rentNetWorth || 0)} sub={`${housingParams.yearsToCompare} 年後`} color={housingDiff > 0 ? "var(--accent-primary)" : "var(--text-secondary)"} />
                    <StatCard label="買房的淨資產" value={formatTWD(housingFinal?.buyNetWorth || 0)} sub={`${housingParams.yearsToCompare} 年後`} color={housingDiff <= 0 ? "var(--accent-primary)" : "var(--text-secondary)"} />
                    <StatCard label="兩者相差" value={`${housingDiff > 0 ? "租屋多" : "買房多"} ${formatTWD(Math.abs(housingDiff))}`} color={housingDiff > 0 ? "var(--accent-success)" : "var(--accent-secondary)"} />
                    <StatCard label={housingGraceYears > 0 ? "每月房貸（寬限期後）" : "每月房貸"} value={formatTWD(displayMortgage)} sub={`每月房租 ${formatTWD(housingParams.monthlyRent)}`} />
                  </div>
                  <div className="glass-card p-5">
                    <h3 className="font-semibold text-base mb-4" style={{ color: "var(--text-primary)" }}>租屋和買房，淨資產怎麼變</h3>
                    <CompareChart data={housingData} loanYears={housingParams.loanYears} yearsToCompare={housingParams.yearsToCompare} />
                  </div>
                  <div className="glass-card p-5">
                    <h3 className="font-semibold text-base mb-3" style={{ color: "var(--text-primary)" }}>📋 這個比較怎麼算</h3>
                    <ul className="space-y-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                      <li>• <b style={{ color: "var(--text-primary)" }}>公平比較的前提</b>：兩種做法每個月從口袋拿出的錢一樣多。比較便宜的一方，把每月省下的錢全部拿去投資。</li>
                      <li>• 第一個月，兩種做法的淨資產一樣，都等於「初始總資金」。</li>
                      <li>• 租屋的資產全部是投資；買房的資產 = 房子市值 + 投資市值 − 還沒還的房貸。</li>
                      <li>• 為了簡單，沒有算進買賣房子的費用（仲介費、土地增值稅、契稅等）。</li>
                      <li>• 這個比較只是試算，不是買房或租屋的建議。</li>
                    </ul>
                  </div>
                </>
              ) : activeTab === "mc" ? (
                <>
                  {!mcResult ? (
                    <div className="glass-card p-6 sm:p-10 flex flex-col items-center justify-center text-center min-h-[400px]">
                      <div className="text-6xl mb-4 animate-float" aria-hidden="true">🎲</div>
                      <h3 className="text-xl font-bold mb-3">看看 1,000 種不同的未來</h3>
                      <p className="text-base max-w-md mx-auto" style={{ color: "var(--text-secondary)" }}>
                        市場有好年也有壞年，不會每年都一樣。這裡一次試算 1,000 種可能的未來（蒙地卡羅模擬），看看有幾種情況錢夠用。全部在你的瀏覽器裡算，資料不會上傳。
                      </p>
                      <button
                        type="button"
                        onClick={runMonteCarlo}
                        disabled={isLoadingMC}
                        aria-busy={isLoadingMC}
                        className="mt-6 min-h-11 px-6 py-2 rounded-full font-semibold cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2"
                        style={{ background: "var(--accent-primary-dim)", color: "var(--accent-primary)", border: "1px solid var(--border-accent)", "--tw-ring-color": "var(--accent-primary)" } as React.CSSProperties}
                      >
                        {isLoadingMC ? "正在試算 1,000 種未來…" : `🚀 ${MC_RUN_BUTTON_LABEL}`}
                      </button>
                      {mcError && (
                        <div role="alert" className="mt-4 px-4 py-2.5 rounded-lg text-sm" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--text-danger)" }}>
                          ⚠️ {mcError}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {isMcStale && (
                        <div role="status" className="px-4 py-2.5 rounded-lg text-sm flex flex-wrap items-center justify-between gap-3" style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", color: "var(--text-warning)" }}>
                          <span>⚠️ 數字改過了，下面的結果還是用舊的數字算的。</span>
                          <button
                            type="button"
                            onClick={runMonteCarlo}
                            disabled={isLoadingMC}
                            aria-busy={isLoadingMC}
                            className="shrink-0 min-h-11 px-2 font-semibold underline underline-offset-2 cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text-warning)] rounded"
                          >
                            {isLoadingMC ? "正在重新試算…" : "用新的數字重算"}
                          </button>
                        </div>
                      )}
                      {mcError && (
                        <div role="alert" className="px-4 py-2.5 rounded-lg text-sm" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--text-danger)" }}>
                          ⚠️ {mcError}
                        </div>
                      )}
                      {/* 一句白話先講結論（易讀標準 §3：先講結論，數字旁附白話解讀） */}
                      {mcSummary && (
                        <div className="glass-card p-5 sm:p-6" style={{ borderColor: "var(--border-accent)" }}>
                          <p className="text-sm font-medium mb-2" style={{ color: "var(--text-secondary)" }}>這次試算的結果</p>
                          <p className="text-xl sm:text-2xl font-bold leading-snug" style={{ color: "var(--text-primary)" }}>
                            {mcSummary.headline}
                          </p>
                          <p className="text-base mt-2" style={{ color: "var(--text-secondary)" }}>{mcSummary.detail}</p>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="glass-card p-5 relative overflow-hidden flex flex-col">
                          <div aria-hidden="true" className={`absolute top-0 right-0 w-24 h-24 blur-3xl opacity-20 ${mcResult.successRate > 90 ? 'bg-green-500' : mcResult.successRate > 70 ? 'bg-yellow-500' : 'bg-red-500'}`} />
                          <div className="relative flex flex-wrap items-center gap-x-1">
                            <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>錢夠用到最後的機率</p>
                            <ExplainToggle term="錢夠用到最後的機率">
                              1,000 種情況裡，錢一直沒有用完的占幾成。也叫「成功率」。100% 減掉它，就是錢提早用完的機率。
                            </ExplainToggle>
                          </div>
                          <p className="relative text-4xl font-bold" style={{ color: mcResult.successRate > 90 ? 'var(--accent-success)' : mcResult.successRate > 70 ? 'var(--accent-warning)' : 'var(--text-danger)' }}>
                            {mcResult.successRate}%
                          </p>
                          <p className="relative text-sm mt-2" style={{ color: "var(--text-secondary)" }}>
                            {mcResult.successRate > 90 ? "很穩" : mcResult.successRate > 70 ? "要留意" : "風險高"} · 錢提早用完的機率 {Math.round((100 - mcResult.successRate) * 100) / 100}%
                          </p>
                        </div>
                        <div className="glass-card p-5 flex flex-col">
                          <div className="flex flex-wrap items-center gap-x-1">
                            <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>一般情況</p>
                            <ExplainToggle term="一般情況">
                              把 1,000 種結果由少到多排好，正中間那一個（中位數，P50）。一半的情況比它好，一半比它差。
                            </ExplainToggle>
                          </div>
                          <p className="text-3xl font-bold" style={{ color: "var(--text-primary)" }}>{formatTWD(mcResult.medianEndingWealth)}</p>
                          <p className="text-sm mt-2" style={{ color: "var(--text-secondary)" }}>第 {mcLast?.year ?? basicParams.investmentYears} 年的帳面淨資產</p>
                        </div>
                        <div className="glass-card p-5 flex flex-col">
                          <div className="flex flex-wrap items-center gap-x-1">
                            <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>運氣差時</p>
                            <ExplainToggle term="運氣差時">
                              1,000 種結果裡最差的一成（P10）。大約只有 100 種情況比這個數字還差，例如連續下跌又遇到突發大跌。
                            </ExplainToggle>
                          </div>
                          <p className="text-3xl font-bold" style={{ color: "var(--text-danger)" }}>
                            {formatTWD(mcLast?.p10 ?? 0)}
                          </p>
                          <p className="text-sm mt-2" style={{ color: "var(--text-secondary)" }}>最差一成的情況，第 {mcLast?.year ?? basicParams.investmentYears} 年</p>
                        </div>
                      </div>
                      <div className="glass-card p-5">
                        <h3 className="font-semibold text-base mb-1" style={{ color: "var(--text-primary)" }}>1,000 種未來的資產走勢</h3>
                        <p className="text-sm mb-4" style={{ color: "var(--text-secondary)" }}>
                          中間的線是一般情況。深色帶是中間一半的情況，淺色帶是運氣差到運氣好（中間八成）。
                        </p>
                        <FanChart data={mcResult.percentilePaths} />
                      </div>
                      <div className="glass-card p-5">
                        <h3 className="font-semibold text-base mb-3" style={{ color: "var(--text-primary)" }}>📋 這個試算怎麼算</h3>
                        <ul className="space-y-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                          <li>• 每次固定試算 1,000 種情況。每一年隨機抽一個報酬率（對數常態分配），平均等於你設定的年化報酬率。好壞差多少，由「每年漲跌幅度」決定，單年最多跌 100%。再換成每個月，結算投入、花費和貸款。</li>
                          <li>• <b style={{ color: "var(--text-primary)" }}>「錢提早用完」</b>是指投資帳戶在某一年年底歸零，付不出生活費或貸款。「錢夠用到最後的機率」就是沒有發生這件事的比例。工作存錢期如果每月投入比扣款多，錢不會提早用完。</li>
                          <li>• 圖表和「一般情況」顯示的是<b style={{ color: "var(--text-primary)" }}>帳面淨資產</b>：已扣掉還沒還的貸款，但沒有扣通膨。這和「{TAB_LABELS.basic}」裡「換算成今天的購買力」那條線不一樣。</li>
                          <li>• 退休後每月的花費，每年跟著通膨增加，也會乘上「家庭人數變化」的生活費倍數。每月投入每年依調薪幅度增加。</li>
                          <li>• 歷史大股災：那一年所有情況都跌同樣的幅度。每年突發大跌：每一年都有你設定的機率突然大跌。遇到歷史大股災的那一年，只算歷史跌幅。股災時自動省錢：前一年下跌時，這一年的生活費照比例少花。</li>
                          <li>• 「進階：手續費與保險」裡的費用會從年化報酬率扣掉，保費每月扣款。這裡<b style={{ color: "var(--text-primary)" }}>沒有</b>算進「人生大事」。</li>
                        </ul>
                      </div>
                      {/* 結果後的「下一步」：同一位開發者的其他免費工具（只列有網址的），不給買賣建議 */}
                      <NextStepCard />
                    </div>
                  )}
                </>
              ) : activeTab === "goal" ? (
                <GoalPlannerResults
                  currentAssets={basicParams.currentAssets}
                  currentReturn={basicParams.annualReturn}
                  currentInvestment={basicParams.monthlyInvestment}
                  salaryGrowthRate={basicParams.salaryGrowthRate}
                  targetAssets={targetAssets}
                  targetYears={targetYears}
                />
              ) : null}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export default function SimulatorPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex text-center items-center justify-center pt-20">載入中...</div>}>
      <SimulatorContent />
    </Suspense>
  );
}
