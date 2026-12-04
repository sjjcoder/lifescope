import { BasicParams, HousingParams, MCParams } from "./calculator";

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

// 給 React useSyncExternalStore 用：同一份 localStorage 內容一定回傳同一個陣列（否則會無限重繪），
// 所以依原始字串快取解析結果。回傳的陣列請當成唯讀，要改就複製一份。
const EMPTY: Scenario[] = [];
let cache: { raw: string | null; list: Scenario[] } | null = null;
const listeners = new Set<() => void>();

export function getScenarios(): Scenario[] {
  if (typeof window === 'undefined') return EMPTY;
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY; // 瀏覽器封鎖儲存空間（隱私模式、iframe 等）
  }
  if (cache && cache.raw === raw) return cache.list;
  let list = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed.filter(isScenario);
  } catch {
    list = EMPTY;
  }
  cache = { raw, list };
  return list;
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
  const existing = getScenarios();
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
  const scenarios = getScenarios();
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
  const scenarios = getScenarios();
  const filtered = scenarios.filter(s => s.id !== id);
  if (filtered.length === scenarios.length) return false;
  writeScenarios(filtered);
  return true;
}

export function canSaveMore(): boolean {
  return getScenarios().length < MAX_FREE_SCENARIOS;
}
