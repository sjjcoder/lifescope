"use client";

import React, { useState } from "react";
import { Scenario } from "@/lib/scenarios";

/**
 * 存檔／載入／刪除後顯示的一句話。tone 決定長相：成功是綠字；
 * 沒做成（沒存成功、沒刪除成功、還沒取名、已滿 3 組）是紅色框加 ⚠️，螢幕閱讀器用 role="alert" 馬上唸。
 */
export interface ScenarioMessage {
  text: string;
  tone: "success" | "error";
}

interface ScenarioManagerProps {
  scenarios: Scenario[];
  saveName: string;
  setSaveName: (v: string) => void;
  handleSave: () => void;
  handleLoad: (scenario: Scenario) => void;
  handleDelete: (id: string) => void;
  saveMessage: ScenarioMessage | null;
}

export default function ScenarioManager({
  scenarios,
  saveName,
  setSaveName,
  handleSave,
  handleLoad,
  handleDelete,
  saveMessage,
}: ScenarioManagerProps) {
  // 刪除採兩段式確認，避免一鍵誤刪（localStorage 沒有回收桶）
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <div className="mt-6 pt-5 border-t" style={{ borderColor: "var(--border-subtle)" }}>
      <p className="text-sm font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
        💾 把目前的數字存成劇本（已存 {scenarios.length}/3 組，只存在這台裝置）
      </p>
      <div className="flex gap-2">
        <input
          type="text"
          aria-label="劇本名稱"
          placeholder="幫劇本取個名字"
          value={saveName}
          onChange={(e) => setSaveName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSave();
          }}
          className="input-field !py-2 flex-1 min-w-0"
          maxLength={20}
        />
        {/* 次要按鈕：易讀標準 §2「每頁只有一個最主要的按鈕」。存檔是輔助功能，這兩個分頁的主要操作是拉滑桿 */}
        <button type="button" onClick={handleSave} className="btn-secondary min-h-11 !py-2 !px-4 text-base shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-[var(--bg-card)]">
          存檔
        </button>
      </div>
      {/* 兩個常駐的 live region（先放在頁面上、再把字放進去，螢幕閱讀器才唸得穩）：
          成功用 role="status" 輕聲播報；沒做成用 role="alert" 馬上播報。
          曾經的問題：失敗訊息和「已儲存」一樣是綠字、一樣大小，看起來像存好了。失敗改用紅色框＋⚠️（--text-danger 在兩種主題都 ≥ 4.5:1，
          npm run check:contrast 的「錯誤提示（紅色淡底）」），和模擬試算的錯誤提示同一個樣子。 */}
      <div className="mt-2 min-h-[1.6em]">
        <p role="status" className="text-sm" style={{ color: "var(--accent-primary)" }}>
          {saveMessage?.tone === "success" ? saveMessage.text : null}
        </p>
        <div role="alert">
          {saveMessage?.tone === "error" && (
            <p className="px-4 py-2.5 rounded-lg text-sm font-medium" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--text-danger)" }}>
              <span aria-hidden="true">⚠️ </span>
              {saveMessage.text}
            </p>
          )}
        </div>
      </div>
      {scenarios.length > 0 && (
        <ul className="mt-2 space-y-2">
          {scenarios.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 p-1.5 rounded-lg text-base"
              style={{ background: "var(--bg-secondary)" }}
            >
              <button
                type="button"
                onClick={() => handleLoad(s)}
                aria-label={`載入劇本「${s.name}」`}
                className="text-left flex-1 min-w-0 min-h-11 px-2 truncate font-medium hover:text-[var(--accent-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
                style={{ color: "var(--text-primary)" }}
              >
                {s.name}
              </button>
              {confirmDeleteId === s.id ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      handleDelete(s.id);
                      setConfirmDeleteId(null);
                    }}
                    className="text-sm min-h-11 px-3 rounded bg-[var(--bg-danger-soft)] hover:bg-[var(--bg-danger-soft-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    style={{ color: "var(--text-danger)" }}
                  >
                    確定刪除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="text-sm min-h-11 px-3 rounded hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(s.id)}
                  aria-label={`刪除劇本「${s.name}」`}
                  className="w-11 h-11 shrink-0 flex items-center justify-center text-base rounded hover:bg-[var(--bg-danger-soft)] hover:!text-[var(--text-danger)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  style={{ color: "var(--text-secondary)" }}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
