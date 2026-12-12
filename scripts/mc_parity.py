"""
產生 lib/montecarlo.ts 的比對基準：直接 import backend/monte_carlo/lambda_function.py 的 run_simulation（NumPy 版），
把結果寫成 tests/fixtures/montecarlo-parity.json，給 tests/montecarlo.test.ts 比對。

    python scripts/mc_parity.py

內容分三段：
  deterministic  波動率 0、沒有隨機跳躍的情境（含槓桿、續借、人生階段、黑天鵝、動態提領、夾限與怪輸入），
                 TS 版必須逐位相同。
  rejected       Python 會拒絕（Lambda 回 400）的輸入，TS 版必須丟錯。
  statistical    隨機情境：每組用 50 個種子各跑 20,000 條路徑，記錄期末 P10／P50／P90／中位數與破產機率的平均
                 （以及各種子之間的標準差 seedSpread，方便判斷雜訊大小）。TS 版用自己的亂數重跑，
                 誤差須在 2% 以內（破產機率：絕對 1.5 個百分點）。
                 只跑一次 20,000 條時，退休情境的中位數與 P90 光是抽樣雜訊就有 1–2%（見 seedSpread），
                 2% 的門檻會隨種子忽過忽不過；實測 20 個種子的平均仍會偏 0.6–0.9%。取 50 次平均後，
                 基準本身的雜訊約 0.1–0.2%，比對才量得到實作差異。

不修改 lambda_function.py：路徑數只在這個行程裡改 NUM_SIMULATIONS。Lambda 只用標準函式庫與 NumPy，不需要 stub。
"""
from __future__ import annotations

import copy
import json
import os
import platform
import statistics
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, os.path.join(ROOT, "backend", "monte_carlo"))

import lambda_function as lf  # noqa: E402

OUT = os.path.join(ROOT, "tests", "fixtures", "montecarlo-parity.json")

STAT_PATHS = 20_000
STAT_SEEDS = [20261204 + i for i in range(50)]
STAT_KEYS = ("p10", "p50", "p90", "medianEndingWealth", "ruinProbability")

DEFAULT_STAGES = [
    {"endYear": 10, "familySize": 1},
    {"endYear": 30, "familySize": 3},
    {"endYear": 50, "familySize": 2},
]

# app/simulator/page.tsx 預設畫面送出的 payload（財富累積期、未開槓桿／劇本／跳躍）
PAGE_DEFAULT = {
    "initialAssets": 500_000,
    "monthlyContribution": 15_000,
    "monthlyWithdrawal": 0,
    "monthlyInsurance": 0,
    "years": 30,
    "expectedReturn": 7,
    "volatility": 15,
    "inflationMean": 2,
    "blackSwanEvents": [],
    "jumpProbability": 0,
    "jumpImpact": 20,
    "isDynamic": False,
    "dynamicRatio": 20,
    "lifeStages": DEFAULT_STAGES,
    "salaryGrowthRate": 3,
    "leverageAmount": 0,
    "leverageRate": 0,
    "leverageYears": 0,
    "leverageRecurYears": 0,
}


def with_(base: dict, **changes) -> dict:
    out = copy.deepcopy(base)
    out.update(changes)
    return out


DET_BASE = with_(PAGE_DEFAULT, volatility=0)
RETIRE_BASE = with_(DET_BASE, initialAssets=12_000_000, monthlyContribution=0, monthlyWithdrawal=45_000, lifeStages=[])

DETERMINISTIC = [
    ("page default, volatility 0 (30 years)", DET_BASE),
    ("leverage 1M at 2.5% for 7y, refinance every 7y",
     with_(DET_BASE, leverageAmount=1_000_000, leverageRate=2.5, leverageYears=7, leverageRecurYears=7)),
    ("leverage 5y, refinance every 8y (no phantom payments)",
     with_(DET_BASE, leverageAmount=1_000_000, leverageRate=2.5, leverageYears=5, leverageRecurYears=8)),
    ("leverage amount with 0 years is ignored", with_(DET_BASE, leverageAmount=1_000_000, leverageRate=2.5, leverageYears=0)),
    ("zero-rate loan", with_(DET_BASE, leverageAmount=600_000, leverageRate=0, leverageYears=5)),
    ("insurance premium, no salary growth, 0% inflation",
     with_(DET_BASE, monthlyInsurance=2_500, salaryGrowthRate=0, inflationMean=0)),
    ("retirement, unsorted stages with duplicate endYear, 40 years",
     with_(RETIRE_BASE, years=40, lifeStages=[{"endYear": 30, "familySize": 3}, {"endYear": 10, "familySize": 1},
                                              {"endYear": 10, "familySize": 4}])),
    ("retirement runs out of money (ruin 100%)",
     with_(RETIRE_BASE, initialAssets=1_000_000, monthlyWithdrawal=50_000, years=10)),
    ("all zero: balance 0 at year end counts as ruin",
     with_(DET_BASE, initialAssets=0, monthlyContribution=0, monthlyWithdrawal=0)),
    ("crash events + dynamic withdrawal, event beyond horizon ignored",
     with_(RETIRE_BASE, isDynamic=True, dynamicRatio=20,
           blackSwanEvents=[{"year": 5, "drop": 40}, {"year": 13, "drop": 50}, {"year": 99, "drop": 80}])),
    ("negative return, dynamic does not cut year 1",
     with_(RETIRE_BASE, expectedReturn=-10, isDynamic=True, years=8)),
    ("legacy blackSwanYear/blackSwanDrop = 100% crash",
     with_(DET_BASE, blackSwanYear=4, blackSwanDrop=100)),
    ("legacy blackSwanYear overrides the same year in blackSwanEvents",
     with_(DET_BASE, blackSwanEvents=[{"year": 6, "drop": 20}], blackSwanYear=6)),
    ("jump probability 100% is deterministic",
     with_(DET_BASE, jumpProbability=100, jumpImpact=25)),
    ("leverage + recur + insurance + crash + dynamic together",
     with_(RETIRE_BASE, leverageAmount=2_000_000, leverageRate=3, leverageYears=7, leverageRecurYears=7,
           monthlyInsurance=2_000, isDynamic=True, blackSwanEvents=[{"year": 3, "drop": 35}], years=25)),
    ("lambda defaults with volatility 0", {"volatility": 0}),
    # --- 夾限 ---
    ("clamp: years 150 -> 100, expectedReturn -999 -> -50, initialAssets 1e12 -> 1e10",
     with_(DET_BASE, years=150, expectedReturn=-999, initialAssets=1e12)),
    ("clamp: years 10.9 truncates to 10", with_(DET_BASE, years=10.9)),
    ("clamp: years -3 -> 1, volatility -5 -> 0", with_(DET_BASE, years=-3, volatility=-5)),
    ("clamp: withdrawal 2e7 -> 1e7, inflation 80 -> 50, salary growth 99 -> 20",
     with_(RETIRE_BASE, monthlyWithdrawal=2e7, inflationMean=80, salaryGrowthRate=99, monthlyContribution=1e9)),
    ("clamp: leverageYears 7.8 -> 7, leverageRecurYears 3.9 -> 3",
     with_(DET_BASE, leverageAmount=1_000_000, leverageRate=2.5, leverageYears=7.8, leverageRecurYears=3.9)),
    ("only the first 10 lifeStages count",
     with_(RETIRE_BASE, years=40, lifeStages=[{"endYear": i + 1, "familySize": 1 + i % 6} for i in range(12)])),
    ("only the first 20 blackSwanEvents count",
     with_(DET_BASE, blackSwanEvents=[{"year": i, "drop": 1} for i in range(1, 26)])),
    ("odd stage values follow Python int()",
     with_(RETIRE_BASE, years=30, lifeStages=["bad", {"endYear": None}, {"endYear": "12", "familySize": True},
                                              {"endYear": 25.9, "familySize": 9}, {"endYear": -3, "familySize": 0},
                                              {"endYear": "1.5"}, {"familySize": 5}])),
    ("odd event values follow Python int()/float()",
     with_(DET_BASE, blackSwanEvents=[{"year": "7", "drop": "35.5"}, {"year": 9, "drop": "nan"},
                                      {"year": 10, "drop": "Infinity"}, {"year": 4.9, "drop": True},
                                      {"year": "x", "drop": 50}, {"year": 3}, [1, 2], {"year": 12, "drop": None},
                                      {"year": 14, "drop": -20}, {"year": 15, "drop": " 1_0 "}])),
    ("isDynamic uses Python truthiness: 'no' is true", with_(RETIRE_BASE, isDynamic="no", expectedReturn=-5, years=6)),
    ("isDynamic uses Python truthiness: [] is false", with_(RETIRE_BASE, isDynamic=[], expectedReturn=-5, years=6)),
    ("lifeStages / blackSwanEvents of the wrong type are ignored",
     with_(DET_BASE, lifeStages={"endYear": 5}, blackSwanEvents="none")),
]

REJECTED = [
    ("years is null", {"years": None}),
    ("years is a string", {"years": "10"}),
    ("initialAssets is a boolean", {"initialAssets": True}),
    ("volatility is an object", {"volatility": {}}),
    ("monthlyWithdrawal is an array", {"monthlyWithdrawal": [1]}),
    ("dynamicRatio is a boolean", {"dynamicRatio": False}),
    # 曾經有一項「loan rate too small to amortize」（leverageRate 1e-14：(1 + r) ** months == 1.0，
    # Lambda 的 _monthly_loan_payment 會 ZeroDivisionError），要求 TS 版也丟錯。2026-12 起網站的三個引擎
    # （lib/calculator.ts、lib/montecarlo.ts、backend/report/engine.py）對月利率低於 1e-9 一律改用 0% 的算法（本金 ÷ 月數），
    # 不再拒絕；舊 Lambda 網站已不用、照舊會拒絕，所以這一項不再比對（tests/montecarlo.test.ts 另外驗證新的規則）。
]

STATISTICAL = [
    ("accumulation (page default, 15% volatility)", PAGE_DEFAULT),
    ("retirement with moderate ruin risk", with_(RETIRE_BASE, volatility=15, monthlyWithdrawal=40_000)),
    ("stress: jumps + leverage refinance + dynamic + crashes + stages",
     with_(RETIRE_BASE, initialAssets=25_000_000, monthlyWithdrawal=25_000, monthlyInsurance=1_500, years=35,
           expectedReturn=7, volatility=16, jumpProbability=6, jumpImpact=25, isDynamic=True, dynamicRatio=20,
           leverageAmount=1_000_000, leverageRate=2.5, leverageYears=10, leverageRecurYears=10,
           blackSwanEvents=[{"year": 5, "drop": 30}, {"year": 13, "drop": 25}],
           lifeStages=[{"endYear": 10, "familySize": 2}, {"endYear": 25, "familySize": 1}])),
]


def run(payload: dict, num_simulations: int, seed: int) -> dict:
    lf.NUM_SIMULATIONS = num_simulations
    return lf.run_simulation(copy.deepcopy(payload), seed=seed)


def summarize(result: dict) -> dict:
    final = result["percentilePaths"][-1]
    return {
        "p10": final["p10"],
        "p50": final["p50"],
        "p90": final["p90"],
        "medianEndingWealth": result["medianEndingWealth"],
        "ruinProbability": result["ruinProbability"],
    }


def dumps(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def main() -> int:
    deterministic = [{"name": name, "payload": payload, "result": run(payload, 1000, 0)}
                     for name, payload in DETERMINISTIC]
    for case in deterministic:
        rows = case["result"]["percentilePaths"]
        assert all(r["p10"] == r["p90"] for r in rows), f"not deterministic: {case['name']}"

    rejected = []
    for name, payload in REJECTED:
        try:
            run(payload, 1000, 0)
        except (lf.BadRequest, TypeError, ValueError, OverflowError, ZeroDivisionError):
            rejected.append({"name": name, "payload": payload})
        else:
            raise AssertionError(f"Python accepted a payload expected to be rejected: {name}")

    statistical = []
    for name, payload in STATISTICAL:
        runs = [summarize(run(payload, STAT_PATHS, seed)) for seed in STAT_SEEDS]
        statistical.append({
            "name": name,
            "payload": payload,
            "pathsPerSeed": STAT_PATHS,
            "seeds": len(STAT_SEEDS),
            "stats": {k: round(statistics.fmean(r[k] for r in runs), 2) for k in STAT_KEYS},
            "seedSpread": {k: round(statistics.pstdev(r[k] for r in runs), 2) for k in STAT_KEYS},
        })

    meta = {
        "generator": "scripts/mc_parity.py",
        "source": "backend/monte_carlo/lambda_function.py run_simulation",
        "python": platform.python_version(),
        "numpy": np.__version__,
    }

    lines = ["{", f'  "meta": {dumps(meta)},', '  "deterministic": [']
    lines.append(",\n".join(f"    {dumps(c)}" for c in deterministic))
    lines.append("  ],")
    lines.append('  "rejected": [')
    lines.append(",\n".join(f"    {dumps(c)}" for c in rejected))
    lines.append("  ],")
    lines.append('  "statistical": [')
    lines.append(",\n".join(f"    {dumps(c)}" for c in statistical))
    lines.append("  ]")
    lines.append("}")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")

    sys.stdout.reconfigure(encoding="utf-8")
    print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(deterministic)} deterministic, {len(rejected)} rejected, "
          f"{len(statistical)} statistical ({len(STAT_SEEDS)} seeds x {STAT_PATHS:,} paths)")
    for c in statistical:
        print(f"  {c['name']}: {c['stats']} spread {c['seedSpread']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
