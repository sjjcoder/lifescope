import type { BasicParams, CustomEvent, HousingParams, LifeStage, MCParams } from "./calculator.ts";
import { FAMILY_MULTIPLIERS } from "./calculator.ts";
import {
  BASIC_FIELD_RANGES,
  DEFAULT_BASIC_PARAMS,
  DEFAULT_HOUSING_PARAMS,
  EVENT_FIELD_RANGES,
  HOUSING_FIELD_RANGES,
  LIFE_STAGE_RANGES,
  MC_FIELD_RANGES,
  clampToRange,
  type FieldRange,
} from "./defaults.ts";
import { clampMoneyInput } from "./money.ts";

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
//
// 曾經的問題（上面修法帶進來的）：缺 salaryGrowthRate 的舊劇本被補成畫面預設的 3%。可是那些劇本存檔時沒有調薪，
// 試算引擎對缺值也是當成 0（calculateProjection 的 salaryGrowthRate = 0）。以現有 50 萬、月投資 1.5 萬、30 年為例，
// 載入後期末資產多了約 30%、財務自由早 3 年，畫面上卻沒有任何提示。
// 所以分兩種情況：欄位「沒有存」用存檔當時的意思（LEGACY_MISSING_BASIC）；欄位「有存、但壞掉」（null、字串、Infinity）
// 那時本來就算不出數字，才改用畫面預設值。
//
// 另一個問題：金額上限（lib/money.ts 的 MAX_MONEY_INPUT）只夾住輸入框，載入劇本沒有夾。上限加上以前存的劇本、
// 或手改過的 localStorage，可以帶進 1.5e308 這種金額，滑桿放大後的上限變成 Infinity。所以金額欄位載入時也夾住。
//
// 同樣的問題也發生在百分比與年數：載入時不檢查範圍，劇本裡的投資報酬率 1e9%、比較年數 1e9 原樣放進畫面，
// 統計卡露出科學記號、分頁卡死。現在這些欄位載入時夾進 lib/defaults.ts 的範圍（和輸入框同一份）。
//
// 曾經的問題（人生事件開關）：2026-04-30（2c90ae8）存的劇本有人生事件、還沒有「開啟人生事件」開關，
// 當時的試算引擎一律把事件算進去；05-01（91175c9）加上開關後，引擎把「沒有開關」當成關閉。
// 載入這段時間的劇本時事件被關掉，期末資產和存檔當時不一樣（例如第 5 年買車 80 萬：多出約 434 萬）。
// 所以存檔沒有開關、但有事件時，載入後把開關打開。

/**
 * 舊劇本「沒有這個欄位」時用的值：存檔當時試算引擎就是這樣算的，不能拿畫面預設值補，否則數字會悄悄變掉。
 * - salaryGrowthRate：2026-04-21（9c82a19）才加上。以前的劇本是用「不調薪」算的，引擎對缺值也是 0；畫面預設是 3%。
 * - isEventsEnabled：看有沒有事件，不能用固定值，另外在 toLoadedBasicParams 處理（見上面）。
 * 其他後來才加的欄位（借款、摩擦成本、保險、理專）不用列：借款本金、理專開關缺的時候畫面預設和引擎一樣是
 * 「沒有／關閉」，其他欄位只在它們開啟時才生效，算出來的數字一樣
 * （tests/scenarios.test.ts 用 calculateProjection 比對各時期的劇本）。
 */
const LEGACY_MISSING_BASIC: Readonly<Partial<Record<keyof BasicParams, unknown>>> = Object.freeze({ salaryGrowthRate: 0 });

/** 金額欄位（元）：載入時夾在 ±MAX_MONEY_INPUT，和輸入框的上限一樣 */
const BASIC_MONEY_FIELDS = [
  "currentAssets",
  "monthlyIncome",
  "monthlyExpense",
  "monthlyInvestment",
  "leverageAmount",
  "insurancePremium",
] as const satisfies ReadonlyArray<keyof BasicParams>;
const HOUSING_MONEY_FIELDS = ["initialCapital", "housePrice", "monthlyRent"] as const satisfies ReadonlyArray<keyof HousingParams>;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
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

/**
 * 以 base 為底，saved 裡型別相符的欄位蓋上去；base 沒有的欄位不收。回傳全新的物件。
 * saved 完全沒有某個欄位、而 missing 有列這個欄位時，用 missing 的值（舊劇本存檔當時的意思），不用 base。
 */
function pickKnownFields<T extends object>(base: T, saved: unknown, missing: Readonly<Record<string, unknown>> = {}): T {
  const src = asRecord(saved);
  const out = { ...base } as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(base)) {
    if (isSameKind(fallback, src[key])) out[key] = src[key];
    else if (!hasOwn(src, key) && hasOwn(missing, key)) out[key] = missing[key];
  }
  return out as unknown as T;
}

/** 金額欄位夾在 ±MAX_MONEY_INPUT（只處理有值的數字欄位） */
function clampMoneyFields<T extends object>(params: T, fields: ReadonlyArray<keyof T>): T {
  const out = params as Record<keyof T, unknown>;
  for (const key of fields) {
    const value = out[key];
    if (typeof value === "number") out[key] = clampMoneyInput(value);
  }
  return params;
}

/** 百分比與年數欄位夾進 lib/defaults.ts 的範圍（和輸入框同一份）。只處理有值的數字欄位。 */
function clampRangeFields<T extends object>(params: T, ranges: Readonly<Partial<Record<keyof T, FieldRange>>>): T {
  const out = params as Record<keyof T, unknown>;
  for (const key of Object.keys(ranges) as Array<keyof T>) {
    const value = out[key];
    const limits = ranges[key];
    if (typeof value === "number" && limits) out[key] = clampToRange(value, limits);
  }
  return params;
}

/**
 * 人生事件：沒有年份或金額（不是有限數）的事件丟掉；其他欄位缺了就用新增事件時的預設值。每個事件都是新物件。
 * 年份與持續年數換成整數、放進 EVENT_FIELD_RANGES（第 1～50 年、持續 1～10 年，和事件設定的輸入框一樣）。
 *
 * 試算引擎算的年份（calculator.ts 的 isEventActiveInYear）：收入中斷是 [年份, 年份 + 持續) 之間的每一個整數年，
 * 單次事件是年份那一年。所以先算出「第一個算到的年」（年份無條件進位）與「最後一個算到的年」，再放進範圍：
 * - 第 1 年以前的部分引擎本來就不算（年從 1 開始），去掉，持續年數跟著變短，算出來和以前一樣；
 * - 整段在第 1 年以前就結束的收入中斷，引擎從來沒算到，直接丟掉（放到第 1 年會讓它「復活」）；
 * - 第 50 年以後才開始的事件，整段往前移到第 50 年開始，長度不變（不能因為開始年被往前夾，就把持續年數加長）；
 * - 持續年數最多 10 年。
 * 輸入框打得出來的事件（第 1～50 年、持續 1～10 年的整數）載入後一個字都不變。
 * 會改變結果的只有以前算不到或超出範圍的事件：第 0 年或非整數年份的單次事件（引擎比對 e.year === 年，永遠對不上）
 * 算在進位後、至少第 1 年；第 50 年以後的事件移到第 50 年；持續超過 10 年的只算 10 年。
 *
 * 曾經的問題（上一版的換算）：持續年數用「結束年減掉被夾過的開始年」，第 55 年、持續 2 年變成第 50 年、持續 7 年
 * （提早退休的 100 年試算多扣 5 年，輸入框也顯示 7 年）；整段在第 1 年以前的收入中斷被夾成第 1 年、持續 1 年，憑空多扣一年。
 */
function toLoadedEvents(value: unknown): CustomEvent[] {
  if (!Array.isArray(value)) return [];
  const { min, max } = EVENT_FIELD_RANGES.year;
  const events: CustomEvent[] = [];
  for (const item of value) {
    const e = asRecord(item);
    if (!isFiniteNumber(e.year) || !isFiniteNumber(e.amount)) continue;
    const type = e.type === 'interruption' ? 'interruption' : 'one-time';
    const duration = isFiniteNumber(e.duration) && e.duration >= 1 ? e.duration : 1;
    const first = Math.ceil(e.year); // 第一個算到的年
    const last = type === 'interruption' ? Math.ceil(e.year + duration) - 1 : first; // 最後一個算到的年
    if (type === 'interruption' && last < min) continue; // 整段在第 1 年以前：引擎從來沒算到
    let start: number;
    let years: number;
    if (first > max) {
      start = max; // 整段往前移，長度不變
      years = last - first + 1;
    } else if (first < min) {
      start = min; // 第 1 年以前的部分去掉
      years = last - min + 1;
    } else {
      start = first;
      years = last - first + 1;
    }
    events.push({
      year: start,
      name: typeof e.name === 'string' ? e.name : '',
      amount: clampMoneyInput(e.amount),
      type,
      duration: clampToRange(years, EVENT_FIELD_RANGES.duration),
      isInsurable: e.isInsurable === true,
    });
  }
  return events;
}

/**
 * 劇本的 params → 複利試算的 state。所有必填欄位一定是有限數：沒存的欄位用存檔當時的意思（LEGACY_MISSING_BASIC），
 * 其他缺的或壞掉的用 DEFAULT_BASIC_PARAMS。金額夾在 ±MAX_MONEY_INPUT，百分比與年數夾進 BASIC_FIELD_RANGES。
 * 沒有存「開啟人生事件」、但有事件的劇本（2026-04-30 存的），事件照存檔當時一樣計入。
 */
export function toLoadedBasicParams(saved: unknown): BasicParams {
  const params = pickKnownFields<BasicParams>(DEFAULT_BASIC_PARAMS, saved, LEGACY_MISSING_BASIC);
  params.customEvents = toLoadedEvents(asRecord(saved).customEvents);
  if (!hasOwn(asRecord(saved), "isEventsEnabled") && params.customEvents.length > 0) params.isEventsEnabled = true;
  // 曾經的問題（夾範圍時帶進來的）：試算引擎把「借款年限 0」當成沒有借款（calculator.ts、montecarlo.ts 都是），
  // 可是年限的範圍是 1～40，夾範圍會把 0 變成 1，「借 100 萬、年限 0」（等於沒借）的劇本載入後變成一筆 1 年期的借款，
  // 頁面還依借款金額打開槓桿開關。所以夾之前先照引擎的意思，把這種劇本的借款金額設成 0。
  if ((params.leverageYears ?? 0) <= 0) params.leverageAmount = 0;
  return clampRangeFields(clampMoneyFields(params, BASIC_MONEY_FIELDS), BASIC_FIELD_RANGES);
}

/**
 * 劇本的 housingParams → 買房 vs 租屋的 state。缺的欄位（例如舊劇本沒有寬限期）用 DEFAULT_HOUSING_PARAMS。
 * 金額夾在 ±MAX_MONEY_INPUT，百分比與年數夾進 HOUSING_FIELD_RANGES。
 */
export function toLoadedHousingParams(saved: unknown): HousingParams {
  const params = clampMoneyFields(pickKnownFields<HousingParams>(DEFAULT_HOUSING_PARAMS, saved), HOUSING_MONEY_FIELDS);
  return clampRangeFields(params, HOUSING_FIELD_RANGES);
}

/**
 * 劇本的 mcParams → 1,000 種未來試算的 state。以目前畫面上的設定為底（舊劇本沒存的欄位維持不變），
 * 但這三個欄位照舊規則：沒存「開啟」就當成關閉；股災年份最小是 1（舊劇本可能存了 0，滑桿最小是 1，0 會讓劇本靜默不生效）。
 * 比例與年數夾進 MC_FIELD_RANGES。
 */
export function toLoadedMcParams(current: MCParams, saved: unknown): MCParams {
  const src = asRecord(saved);
  const merged = pickKnownFields<MCParams>(current, saved);
  return clampRangeFields<MCParams>(
    {
      ...merged,
      phase: src.phase === 'accumulation' || src.phase === 'decumulation' ? src.phase : current.phase,
      isJumpEnabled: src.isJumpEnabled === true,
      isScenarioEnabled: src.isScenarioEnabled === true,
      blackSwanYear: Math.max(1, isFiniteNumber(src.blackSwanYear) ? src.blackSwanYear : 1),
    },
    MC_FIELD_RANGES,
  );
}

/**
 * 劇本的人生階段：剛好 3 段、每段的年份是有限數、人數是 FAMILY_MULTIPLIERS 有的值才採用；否則回傳 null（維持畫面上的設定）。
 * 結束年夾在 LIFE_STAGE_RANGES（1～50，和人生階段的輸入框一樣）；計畫最多 50 年，超過 50 的結束年載入後算出來一樣。
 */
export function toLoadedLifeStages(saved: unknown): LifeStage[] | null {
  if (!Array.isArray(saved) || saved.length !== 3) return null;
  const stages: LifeStage[] = [];
  for (const item of saved) {
    const s = asRecord(item);
    if (!isFiniteNumber(s.endYear) || !isFiniteNumber(s.familySize) || !(s.familySize in FAMILY_MULTIPLIERS)) return null;
    stages.push({ endYear: clampToRange(s.endYear, LIFE_STAGE_RANGES.endYear), familySize: s.familySize });
  }
  return stages;
}
