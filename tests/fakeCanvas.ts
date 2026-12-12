// 測試用的假 canvas：Chart.js 在 node 裡也跑得起來（tests/chartData.test.ts、tests/charts.test.ts 共用）。
// 只會量字寬（每個字 8px）與建立漸層（資產成長曲線的漸層面積要用），其他畫圖的方法都當成什麼都不做。
// 沒有 window／document 時 Chart.js 自動用 BasicPlatform：不監聽事件、不跟著視窗調整大小，圖的大小就是這裡給的 width、height。

export function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas: Record<string, unknown> = { width, height, style: {} };
  const target: Record<PropertyKey, unknown> = {
    canvas,
    measureText: (text: string) => ({ width: String(text).length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  };
  const context = new Proxy(target, {
    get: (t, key) => (key in t ? t[key] : () => {}),
    set: (t, key, value) => {
      t[key] = value;
      return true;
    },
  });
  canvas.getContext = () => context;
  return canvas as unknown as HTMLCanvasElement;
}
