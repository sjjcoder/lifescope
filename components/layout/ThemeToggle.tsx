"use client";

import { useId, useLayoutEffect, useSyncExternalStore } from "react";
import ChoiceButtons from "@/components/ChoiceButtons";
import {
  THEME_OPTIONS,
  applyThemeChoice,
  getServerThemeChoice,
  getThemeChoice,
  setThemeChoice,
  subscribeThemeChoice,
} from "@/lib/theme";

/** 畫面顏色切換：淺色／深色／跟隨系統。選擇存在這台裝置的瀏覽器裡（lib/theme.ts）。 */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const choice = useSyncExternalStore(subscribeThemeChoice, getThemeChoice, getServerThemeChoice);
  const labelId = useId();

  // <head> 裡的 inline script 已經在畫面出現前設好 data-theme。開發模式的 Strict Mode 會重新掛載並清掉
  // <html> 上 React 不認得的屬性，這裡在畫面更新前補回去；正式版本裡等於什麼都沒做。
  useLayoutEffect(() => {
    applyThemeChoice(getThemeChoice(), document.documentElement);
  }, []);

  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <span id={labelId} className="text-sm shrink-0" style={{ color: "var(--text-secondary)" }}>
        畫面顏色
      </span>
      <ChoiceButtons options={THEME_OPTIONS} value={choice} onChange={setThemeChoice} labelledBy={labelId} />
    </div>
  );
}
