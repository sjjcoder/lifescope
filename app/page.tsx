import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Link from "next/link";
import { SITE, FAMILY_HUB, otherFamilyTools } from "@/lib/site";
import {
  BASIC_PANEL_LABEL,
  FIRE_CARD_LABEL,
  MC_RUN_BUTTON_LABEL,
  PHASE_LABELS,
  SHARED_SETTINGS_LABEL,
  START_BUTTON_LABEL,
  TAB_ICONS,
  TAB_LABELS,
} from "@/lib/labels";

// 首頁「三步驟」：每一步都寫出畫面上真的按鈕／分頁名稱（字串與試算頁共用 lib/labels.ts，改名不會對不上）
const STEPS = [
  {
    step: "1",
    title: `按「${START_BUTTON_LABEL}」`,
    desc: `打開試算頁，會先看到「${TAB_ICONS.basic} ${TAB_LABELS.basic}」分頁。`,
  },
  {
    step: "2",
    title: "填上你的數字",
    // 只寫真的會讓畫面變的欄位：月收入不參與任何計算，月支出不改圖、只改財務自由那張卡片。
    // 以前寫「拉動月收入…圖會馬上跟著變」，照做的人第一個拉月收入，卻什麼都沒變。
    desc: `在上方的「${SHARED_SETTINGS_LABEL}」填現有資產、計畫年數。再到「${BASIC_PANEL_LABEL}」拉動月投資額，圖會馬上跟著變。月支出會改變「${FIRE_CARD_LABEL}」的年數。`,
  },
  {
    step: "3",
    title: "看 1,000 種未來",
    desc: `點「${TAB_ICONS.mc} ${TAB_LABELS.mc}」分頁。想看退休後錢夠不夠用，先選「${PHASE_LABELS.decumulation}」，再按「${MC_RUN_BUTTON_LABEL}」。結果會先用一句話告訴你。`,
  },
];

export default function HomePage() {
  const familyTools = otherFamilyTools();

  return (
    <>
      {/* 易讀標準 §2：每頁只有一個最主要的按鈕。首頁的主要按鈕是大標題下面的「開始試算」，
          導覽列、三步驟下面、頁尾上方那幾顆都通往同一個地方，改用次要按鈕樣式，留著當捲到下面時的捷徑。 */}
      <Navbar secondaryStartButton />
      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative min-h-screen flex items-center justify-center overflow-hidden pt-16">
          {/* Background glow effects */}
          <div aria-hidden="true" className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full opacity-20 blur-[120px]" style={{ background: "var(--accent-primary)" }} />
          <div aria-hidden="true" className="absolute bottom-1/4 right-1/4 w-96 h-96 rounded-full opacity-15 blur-[120px]" style={{ background: "#3B82F6" }} />

          <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-20 text-center">
            {/* Badge */}
            <div className="animate-fade-in-up inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-medium mb-8" style={{ background: "var(--accent-primary-dim)", color: "var(--accent-primary)", border: "1px solid var(--border-accent)" }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "var(--accent-primary)" }} aria-hidden="true" />
              免費、原始碼公開 · 1,000 種未來試算（蒙地卡羅）
            </div>

            {/* Headline */}
            <h1 className="animate-fade-in-up animate-delay-100 text-4xl sm:text-5xl md:text-6xl font-bold leading-tight tracking-tight mb-6">
              你的退休計畫
              <br />
              <span className="gradient-text">有多少 % 成功率？</span>
            </h1>

            {/* Subtitle */}
            <p className="animate-fade-in-up animate-delay-200 text-lg sm:text-xl max-w-2xl mx-auto mb-10 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              市場每年有漲有跌，不會每年都一樣。
              <br className="hidden sm:block" />
              這裡一次試算 1,000 種可能的未來，看看你的錢夠不夠用。
            </p>

            {/* CTA Buttons */}
            <div className="animate-fade-in-up animate-delay-300 flex flex-col sm:flex-row gap-4 justify-center">
              <Link href="/simulator" className="btn-accent text-lg !py-3.5 !px-8 inline-block">
                🚀 {START_BUTTON_LABEL}
              </Link>
            </div>

            {/* Social proof：在背景光暈上，用 --text-secondary 保留對比餘裕 */}
            <div className="animate-fade-in-up animate-delay-400 mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-base" style={{ color: "var(--text-secondary)" }}>
              <div className="flex items-center gap-1.5">
                <span style={{ color: "var(--accent-primary)" }}>✦</span> 完全免費
              </div>
              <div className="flex items-center gap-1.5">
                <span style={{ color: "var(--accent-primary)" }}>✦</span> 不用註冊
              </div>
              <div className="flex items-center gap-1.5">
                <span style={{ color: "var(--accent-primary)" }}>✦</span> 手機可用
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-24 relative">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-16">
              <h2 className="text-3xl sm:text-4xl font-bold mb-4">
                不只是<span style={{ color: "var(--accent-primary)" }}>計算機</span>，是人生沙盤推演
              </h2>
              <p className="text-base max-w-xl mx-auto" style={{ color: "var(--text-secondary)" }}>
                把收入、支出、投資和人生大事都放上時間軸，看看未來 30 年會怎麼走。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Feature 1 */}
              <div className="glass-card p-7">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl mb-5" style={{ background: "var(--accent-primary-dim)" }} aria-hidden="true">
                  {TAB_ICONS.basic}
                </div>
                <h3 className="font-semibold text-xl mb-2">{TAB_LABELS.basic}</h3>
                <p className="text-base leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  拉動滑桿，馬上看到資產怎麼長大。可以自己設定每月投入、報酬率和通膨，算出幾年後有多少錢。
                </p>
              </div>

              {/* Feature 2 */}
              <div className="glass-card p-7">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl mb-5" style={{ background: "var(--accent-secondary-dim)" }} aria-hidden="true">
                  {TAB_ICONS.housing}
                </div>
                <h3 className="font-semibold text-xl mb-2">{TAB_LABELS.housing}</h3>
                <p className="text-base leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  頭期款拿去投資，還是拿去買房？比一比 30 年後，哪一種留下的錢比較多。
                </p>
              </div>

              {/* Feature 3 */}
              <div className="glass-card p-7">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl mb-5" style={{ background: "rgba(139, 92, 246, 0.15)" }} aria-hidden="true">
                  {TAB_ICONS.mc}
                </div>
                <h3 className="font-semibold text-xl mb-2">{TAB_LABELS.mc}</h3>
                <p className="text-base leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  市場有好年也有壞年。一次試算 1,000 種可能的未來（蒙地卡羅模擬），告訴你錢提早用完的機率有多高。
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works：每一步都寫出畫面上真的按鈕／分頁名稱 */}
        <section className="py-24" style={{ background: "var(--bg-secondary)" }}>
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-16">
              <h2 className="text-3xl sm:text-4xl font-bold mb-4">三步驟開始試算</h2>
            </div>

            <ol className="space-y-8">
              {STEPS.map((item) => (
                <li key={item.step} className="flex gap-4 sm:gap-6 items-start">
                  <div className="shrink-0 w-14 h-14 rounded-2xl flex items-center justify-center font-bold text-xl" style={{ background: "var(--accent-primary-dim)", color: "var(--accent-primary)" }} aria-hidden="true">
                    {item.step}
                  </div>
                  <div>
                    <h3 className="font-semibold text-xl mb-1">
                      <span className="sr-only">第 {item.step} 步：</span>
                      {item.title}
                    </h3>
                    <p className="text-base" style={{ color: "var(--text-secondary)" }}>{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="text-center mt-12">
              <Link href="/simulator" className="btn-secondary text-lg min-h-12 !px-8 inline-flex items-center justify-center">
                {START_BUTTON_LABEL}
              </Link>
            </div>
          </div>
        </section>

        {/* Scope 免費小工具：同一位開發者的其他免費工具（名單在 lib/site.ts 的 family，沒有網址的不列）。
            用次要按鈕樣式，讓「開始試算」維持全頁唯一最醒目的按鈕（易讀標準 §2）。 */}
        {familyTools.length > 0 && (
          <section aria-labelledby="family-heading" className="py-24">
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <div className="text-center mb-10">
                <h2 id="family-heading" className="text-2xl sm:text-3xl font-bold mb-3">{FAMILY_HUB.name}</h2>
                <p className="text-base" style={{ color: "var(--text-secondary)" }}>
                  同一位開發者做的其他免費工具。
                </p>
              </div>

              <ul className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {familyTools.map((tool) => (
                  <li key={tool.id} className="glass-card p-6 flex flex-col">
                    <h3 className="font-semibold text-xl mb-1">{tool.name}</h3>
                    <p className="text-sm mb-3" style={{ color: "var(--text-secondary)" }}>{tool.kind}</p>
                    <p className="text-base leading-relaxed mb-2" style={{ color: "var(--text-primary)" }}>{tool.oneLine}</p>
                    <p className="text-sm leading-relaxed mb-5" style={{ color: "var(--text-secondary)" }}>適合：{tool.forWho}</p>
                    <a
                      href={tool.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary text-base inline-flex items-center justify-center min-h-12 mt-auto self-start"
                    >
                      {tool.kind === "LINE 官方帳號" ? "加入 LINE 好友" : "打開網站"}
                      <span aria-hidden="true">&nbsp;↗</span>
                      <span className="sr-only">：{tool.name}（另開新視窗）</span>
                    </a>
                  </li>
                ))}
              </ul>

              <p className="text-center mt-8">
                <a
                  href={SITE.hubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base inline-flex items-center min-h-11 underline underline-offset-4 hover:text-[var(--accent-primary)]"
                  style={{ color: "var(--text-primary)" }}
                >
                  看全部 Scope 免費小工具
                  <span aria-hidden="true">&nbsp;↗</span>
                  <span className="sr-only">（另開新視窗）</span>
                </a>
              </p>
            </div>
          </section>
        )}

        {/* Final CTA */}
        <section className="py-24 relative overflow-hidden">
          {/* 裝飾光暈：原本 30% 會讓上面的灰字與漸層字對比掉到 2.4~3.9:1，降到 12% 後文字仍 ≥ 4.5:1（大字漸層 ≥ 3:1） */}
          <div className="absolute inset-0 opacity-[0.12]" aria-hidden="true" style={{ background: "radial-gradient(ellipse at center, var(--accent-primary) 0%, transparent 70%)" }} />
          <div className="relative max-w-3xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="text-3xl sm:text-4xl font-bold mb-6">
              你的財務計畫，<span className="gradient-text">經得起考驗嗎？</span>
            </h2>
            <p className="text-lg mb-8" style={{ color: "var(--text-secondary)" }}>
              免費、不用註冊，現在就能開始。
            </p>
            {/* 次要按鈕、不閃爍：主要按鈕只留大標題下面那一顆 */}
            <Link href="/simulator" className="btn-secondary text-lg min-h-12 !px-10 inline-flex items-center justify-center">
              {START_BUTTON_LABEL}
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
