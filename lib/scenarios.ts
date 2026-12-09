import type { BasicParams, CustomEvent, HousingParams, LifeStage, MCParams } from "./calculator.ts";
import { FAMILY_MULTIPLIERS } from "./calculator.ts";
import { DEFAULT_BASIC_PARAMS, DEFAULT_HOUSING_PARAMS } from "./defaults.ts";

// localStorage 劇本管理
export interface Scenario {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  params: BasicParams;
  housingParams?: HousingParams;
  mcParams?: MCParams;
  lifeStages?: { endYear: number; familySize: number }[];
}


const STORAGE_KEY = 'lifescope_scenarios';
const MAX_FREE_SCENARIOS = 3;

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// localStorage 內容可能被其他分頁、瀏覽器擴充或手動編輯弄壞；載入時只保留形狀正確的劇本，
// 避免 handleLoad 展開 `scenario.params` 時因為 undefined 而讓整頁崩潰。
function isScenario(value: unknown): value is Scenario {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    !!s.params &&
    typeof s.params === 'object' &&
    !Array.isArray(s.params)
  );
}

/** 把 localStorage 的原始字串解析成劇本清單；每次呼叫都是全新的物件。 */
function parseScenarios(raw: string | null): Scenario[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isScenario) : [];
  } catch {
    return [];
  }
}

function readRaw(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

/** 整個物件連同裡面的陣列、物件都凍結：之後誰不小心直接改它，會立刻出錯，而不是悄悄改到存檔清單。 */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

// 給 React useSyncExternalStore 用：同一份 localStorage 內容一定回傳同一個陣列（否則會無限重繪），
// 所以依原始字串快取解析結果。快取的清單整份凍結，只能拿來顯示；要放進畫面的 state 一律經過下面的 toLoaded*()（會產生新物件）。
// 儲存、更新、刪除一律用 readStoredScenarios 重新讀一份，不碰這個快取。
const EMPTY: Scenario[] = deepFreeze<Scenario[]>([]);
let cache: { raw: string | null; list: Scenario[] } | null = null;
const listeners = new Set<() => void>();

export function getScenarios(): Scenario[] {
  if (typeof window === 'undefined') return EMPTY;
  let raw: string | null;
  try {
    raw = readRaw();
  } catch {
    return EMPTY; // 瀏覽器封鎖儲存空間（隱私模式、iframe 等）
  }
  if (cache && cache.raw === raw) return cache.list;
  const parsed = parseScenarios(raw);
  const list = parsed.length === 0 ? EMPTY : deepFreeze(parsed);
  cache = { raw, list };
  return list;
}

/**
 * 寫入前用的讀取：每次都重新 JSON.parse localStorage，拿到和畫面完全無關的新物件。
 * 不能用 getScenarios()：它的快取曾經和畫面的 state 共用物件，畫面上改人生事件時，
 * 存另一組劇本會把改過的數字一起寫回原本的劇本。
 */
function readStoredScenarios(): Scenario[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseScenarios(readRaw());
  } catch {
    return []; // 讀不到儲存空間：和 getScenarios 一樣當成沒有劇本（之後寫入時才會失敗）
  }
}

/** 載入劇本時先複製一份再放進 state：畫面怎麼改都不會動到存檔清單（getScenarios 回傳的清單是凍結的）。 */
export function cloneScenario(scenario: Scenario): Scenario {
  return structuredClone(scenario);
}

/** 伺服器端與 hydration 時的快照：一律是空清單，避免和瀏覽器裡的內容對不上。 */
export function getServerScenarios(): Scenario[] {
  return EMPTY;
}

/** 本分頁儲存／刪除，或其他分頁改了劇本時通知 React 重新讀取。 */
export function subscribeScenarios(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * 寫回 localStorage；成功才通知畫面重新讀取。
 * 瀏覽器封鎖網站資料（或空間滿了）時 setItem 會丟錯。這個錯若從點擊事件裡丟出去，React 不會顯示任何東西，
 * 使用者按「存檔」就像什麼都沒發生。所以這裡接住錯誤、回傳 false，讓呼叫端告訴使用者沒存成功（比照 lib/theme.ts）。
 */
function writeScenarios(list: Scenario[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

/** 存檔結果：limit＝已經存滿 3 組；storage＝瀏覽器不讓網站寫入資料。 */
export type SaveScenarioResult =
  | { ok: true; scenario: Scenario }
  | { ok: false; reason: 'limit' | 'storage' };

export function saveScenario(scenario: Omit<Scenario, 'id' | 'createdAt' | 'updatedAt'>): SaveScenarioResult {
  const existing = readStoredScenarios();
  if (existing.length >= MAX_FREE_SCENARIOS) {
    return { ok: false, reason: 'limit' }; // 免費版上限
  }
  const newScenario: Scenario = {
    ...scenario,
    id: generateId(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!writeScenarios([...existing, newScenario])) return { ok: false, reason: 'storage' };
  return { ok: true, scenario: newScenario };
}

export function updateScenario(id: string, updates: Partial<Omit<Scenario, 'id' | 'createdAt'>>): Scenario | null {
  const scenarios = readStoredScenarios();
  const index = scenarios.findIndex(s => s.id === id);
  if (index === -1) return null;
  const updated: Scenario = {
    ...scenarios[index],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  if (!writeScenarios(scenarios.map((s, i) => (i === index ? updated : s)))) return null; // 寫不進去
  return updated;
}

/** 刪除結果：missing＝這組劇本已經不在（例如別的分頁刪掉了）；storage＝瀏覽器不讓網站寫入資料。 */
export type RemoveScenarioResult =
  | { ok: true; name: string }
  | { ok: false; reason: 'missing' | 'storage' };

/**
 * 刪除一組劇本，並告訴呼叫端刪的是哪一組（畫面要說「已刪除「A」」）。
 * 曾經的問題：刪除成功時畫面什麼都不說，先前「最多只能存 3 組」的紅框還留著，和「已存 2/3 組」同時出現。
 */
export function removeScenario(id: string): RemoveScenarioResult {
  const scenarios = readStoredScenarios();
  const target = scenarios.find(s => s.id === id);
  if (!target) return { ok: false, reason: 'missing' };
  if (!writeScenarios(scenarios.filter(s => s.id !== id))) return { ok: false, reason: 'storage' };
  return { ok: true, name: target.name };
}

/** 回傳 false：找不到這組劇本，或瀏覽器不讓網站寫入資料。 */
export function deleteScenario(id: string): boolean {
  return removeScenario(id).ok;
}

export function canSaveMore(): boolean {
  return readStoredScenarios().length < MAX_FREE_SCENARIOS;
}

// ---- 載入劇本：把存檔內容整理成畫面能用的 state ----
//
// 曾經的問題：isScenario 只檢查外形，載入時只補 4 個欄位的預設值，其他欄位原樣展開。
// 2026-04-21 以前存的劇本沒有 salaryGrowthRate（params 只有 7 個欄位），載入後「年調薪幅度」輸入框拿到 undefined，
// formatNumber 呼叫 undefined.toFixed 讓整個試算頁崩潰（跳到 app/simulator/error.tsx）。
// 存檔裡的 NaN 也會被 JSON.stringify 存成 null。所以載入時從預設值出發，只採用型別對、而且是有限數字的欄位。

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 和 fallback 同一種值才採用：數字要是有限數、布林要是布林、字串要是字串。陣列、物件另外處理。 */
function isSameKind(fallback: unknown, value: unknown): boolean {
  if (typeof fallback === 'number') return isFiniteNumber(value);
  if (typeof fallback === 'boolean') return typeof value === 'boolean';
  if (typeof fallback === 'string') return typeof value === 'string';
  return false;
}

/** 以 base 為底，saved 裡型別相符的欄位蓋上去；base 沒有的欄位不收。回傳全新的物件。 */
function pickKnownFields<T extends object>(base: T, saved: unknown): T {
  const src = asRecord(saved);
  const out = { ...base } as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(base)) {
    if (isSameKind(fallback, src[key])) out[key] = src[key];
  }
  return out as unknown as T;
}

/** 人生事件：沒有年份或金額（不是有限數）的事件丟掉；其他欄位缺了就用新增事件時的預設值。每個事件都是新物件。 */
function toLoadedEvents(value: unknown): CustomEvent[] {
  if (!Array.isArray(value)) return [];
  const events: CustomEvent[] = [];
  for (const item of value) {
    const e = asRecord(item);
    if (!isFiniteNumber(e.year) || !isFiniteNumber(e.amount)) continue;
    events.push({
      year: e.year,
      name: typeof e.name === 'string' ? e.name : '',
      amount: e.amount,
      type: e.type === 'interruption' ? 'interruption' : 'one-time',
      duration: isFiniteNumber(e.duration) && e.duration >= 1 ? e.duration : 1,
      isInsurable: e.isInsurable === true,
    });
  }
  return events;
}

/** 劇本的 params → 複利試算的 state。所有必填欄位一定是有限數，缺的用 DEFAULT_BASIC_PARAMS。 */
export function toLoadedBasicParams(saved: unknown): BasicParams {
  const params = pickKnownFields<BasicParams>(DEFAULT_BASIC_PARAMS, saved);
  params.customEvents = toLoadedEvents(asRecord(saved).customEvents);
  return params;
}

/** 劇本的 housingParams → 買房 vs 租屋的 state。缺的欄位（例如舊劇本沒有寬限期）用 DEFAULT_HOUSING_PARAMS。 */
export function toLoadedHousingParams(saved: unknown): HousingParams {
  return pickKnownFields<HousingParams>(DEFAULT_HOUSING_PARAMS, saved);
}

/**
 * 劇本的 mcParams → 1,000 種未來試算的 state。以目前畫面上的設定為底（舊劇本沒存的欄位維持不變），
 * 但這三個欄位照舊規則：沒存「開啟」就當成關閉；股災年份最小是 1（舊劇本可能存了 0，滑桿最小是 1，0 會讓劇本靜默不生效）。
 */
export function toLoadedMcParams(current: MCParams, saved: unknown): MCParams {
  const src = asRecord(saved);
  const merged = pickKnownFields<MCParams>(current, saved);
  return {
    ...merged,
    phase: src.phase === 'accumulation' || src.phase === 'decumulation' ? src.phase : current.phase,
    isJumpEnabled: src.isJumpEnabled === true,
    isScenarioEnabled: src.isScenarioEnabled === true,
    blackSwanYear: Math.max(1, isFiniteNumber(src.blackSwanYear) ? src.blackSwanYear : 1),
  };
}

/** 劇本的人生階段：剛好 3 段、每段的年份是有限數、人數是 FAMILY_MULTIPLIERS 有的值才採用；否則回傳 null（維持畫面上的設定）。 */
export function toLoadedLifeStages(saved: unknown): LifeStage[] | null {
  if (!Array.isArray(saved) || saved.length !== 3) return null;
  const stages: LifeStage[] = [];
  for (const item of saved) {
    const s = asRecord(item);
    if (!isFiniteNumber(s.endYear) || !isFiniteNumber(s.familySize) || !(s.familySize in FAMILY_MULTIPLIERS)) return null;
    stages.push({ endYear: s.endYear, familySize: s.familySize });
  }
  return stages;
}
