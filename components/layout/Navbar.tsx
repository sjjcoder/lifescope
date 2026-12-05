"use client";
import { useState } from "react";
import Link from "next/link";
import { START_BUTTON_LABEL } from "@/lib/labels";
import ThemeToggle from "./ThemeToggle";

interface NavbarProps {
  /**
   * 在試算頁本身隱藏「開始試算」：那裡它只是連回同一頁，還會和頁面裡的主要按鈕搶眼
   * （易讀標準 §2：每頁只有一個最主要的按鈕）。用 prop 而不是 usePathname，伺服器和瀏覽器渲染結果一定相同。
   */
  hideStartButton?: boolean;
  /**
   * 「開始試算」改用次要按鈕樣式。首頁用：首頁的主要按鈕是大標題下面那顆，導覽列這顆只是捲到下面時的捷徑，
   * 不能和它一樣醒目（易讀標準 §2）。其他頁面（隱私權、服務條款）沒有別的主要按鈕，維持主要樣式。
   */
  secondaryStartButton?: boolean;
}

export default function Navbar({ hideStartButton = false, secondaryStartButton = false }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const startButtonClass = secondaryStartButton ? "btn-secondary" : "btn-accent";

  return (
    <nav className="fixed top-0 left-0 right-0 z-50" style={{ background: "var(--bg-nav)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border-subtle)" }}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 min-h-11 group" aria-label="LifeScope 首頁">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center text-lg" style={{ background: "var(--gradient-button)" }}>
              <span className="font-bold" style={{ color: "var(--text-on-gradient)" }}>L</span>
            </div>
            <span className="font-bold text-lg tracking-tight" style={{ color: "var(--text-primary)" }}>
              Life<span style={{ color: "var(--accent-primary)" }}>Scope</span>
            </span>
          </Link>

          {/* 畫面顏色切換與 CTA（手機版收在選單裡） */}
          <div className="hidden md:flex items-center gap-4">
            <ThemeToggle />
            {!hideStartButton && (
              <Link href="/simulator" className={`${startButtonClass} text-base min-h-11 !py-2 !px-5 inline-flex items-center`}>
                {START_BUTTON_LABEL}
              </Link>
            )}
          </div>

          {/* Mobile hamburger */}
          <button
            id="mobile-menu-toggle"
            type="button"
            className="md:hidden w-11 h-11 flex items-center justify-center rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            style={{ color: "var(--text-secondary)" }}
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? "關閉選單" : "開啟選單"}
            aria-expanded={mobileOpen}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileOpen && (
        <div className="md:hidden border-t" style={{ background: "var(--bg-secondary)", borderColor: "var(--border-subtle)" }}>
          <div className="px-4 py-3 space-y-3">
            <ThemeToggle />
            {!hideStartButton && (
              <div>
                <Link href="/simulator" onClick={() => setMobileOpen(false)} className={`${startButtonClass} text-base min-h-11 !py-2.5 block text-center`}>
                  {START_BUTTON_LABEL}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
