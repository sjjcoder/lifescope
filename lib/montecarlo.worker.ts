// 蒙地卡羅 Web Worker：把 1,000 條路徑的計算移出主執行緒，畫面在模擬時不會卡住。
// 由 app/simulator/page.tsx 以 new Worker(new URL("../../lib/montecarlo.worker.ts", import.meta.url), { type: "module" })
// 建立；Turbopack 會把它打包成同源的靜態 chunk（CSP 的 worker-src 'self' 即可）。計算本身在 lib/montecarlo.ts。

import { handleMonteCarloRequest, type MonteCarloRequest, type MonteCarloResponse } from "./montecarlo.ts";

// tsconfig 的 lib 是 DOM（不是 WebWorker），這裡只描述用到的兩個成員
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MonteCarloRequest>) => void) | null;
  postMessage: (message: MonteCarloResponse) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(handleMonteCarloRequest(event.data));
};
