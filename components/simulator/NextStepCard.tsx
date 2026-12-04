import { FAMILY_TOOLS } from "@/lib/site";

// 蒙地卡羅結果後的「下一步」：只介紹工具做什麼，不給任何買賣建議。
// 依這裡的順序顯示；名單裡沒有網址（還沒上線）的工具自動不列，全部沒有網址時整張卡片不出現。
const NEXT_STEPS: ReadonlyArray<{ id: string; what: string; desc: string }> = [
  {
    id: "thescope",
    what: "記下買進的理由，大跌時提醒你",
    desc: "把當初買的理由寫下來。市場大跌時，它會提醒你回頭看理由還在不在。不給買賣建議。",
  },
  {
    id: "trascope",
    what: "用過去的資料，檢驗你的規則",
    desc: "例如「每月固定投入」這類規則，可以用過去的資料試算看看。不預測未來。",
  },
];

export default function NextStepCard() {
  const steps = NEXT_STEPS.flatMap((step) => {
    const tool = FAMILY_TOOLS.find((t) => t.id === step.id && t.url !== "");
    return tool ? [{ ...step, tool }] : [];
  });

  if (steps.length === 0) return null;

  return (
    <section aria-labelledby="mc-next-step-heading" className="glass-card p-5">
      <h3 id="mc-next-step-heading" className="font-semibold text-base mb-1" style={{ color: "var(--text-primary)" }}>
        下一步
      </h3>
      <p className="text-sm mb-4" style={{ color: "var(--text-secondary)" }}>
        這些是同一位開發者做的免費工具，用不用都可以。
      </p>
      <ul className="space-y-5">
        {steps.map(({ id, what, desc, tool }) => (
          <li key={id}>
            <p className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>{what}</p>
            <p className="text-sm mt-1 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {tool.name}（{tool.kind}）：{desc}
            </p>
            <a
              href={tool.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary text-sm inline-flex items-center justify-center min-h-11 mt-3 !py-2 !px-5"
            >
              {tool.kind === "LINE 官方帳號" ? "加入 LINE 好友" : "打開網站"}
              <span aria-hidden="true">&nbsp;↗</span>
              <span className="sr-only">：{tool.name}（另開新視窗）</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
