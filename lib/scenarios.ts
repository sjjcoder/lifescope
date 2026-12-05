import type { BasicParams, HousingParams, MCParams } from "./calculator.ts";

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
// 所以依原始字串快取解析結果。快取的清單整份凍結，只能拿來顯示；要放進畫面的 state 先用 cloneScenario 複製。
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

function writeScenarios(list: Scenario[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  listeners.forEach((listener) => listener());
}

export function saveScenario(scenario: Omit<Scenario, 'id' | 'createdAt' | 'updatedAt'>): Scenario | null {
  const existing = readStoredScenarios();
  if (existing.length >= MAX_FREE_SCENARIOS) {
    return null; // 免費版上限
  }
  const newScenario: Scenario = {
    ...scenario,
    id: generateId(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  writeScenarios([...existing, newScenario]);
  return newScenario;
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
  writeScenarios(scenarios.map((s, i) => (i === index ? updated : s)));
  return updated;
}

export function deleteScenario(id: string): boolean {
  const scenarios = readStoredScenarios();
  const filtered = scenarios.filter(s => s.id !== id);
  if (filtered.length === scenarios.length) return false;
  writeScenarios(filtered);
  return true;
}

export function canSaveMore(): boolean {
  return readStoredScenarios().length < MAX_FREE_SCENARIOS;
}
