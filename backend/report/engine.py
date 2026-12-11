"""
LifeScope 報告用試算引擎（Python 版）

這是 lib/calculator.ts 的逐行移植：複利試算、FIRE 年數、租買比較、目標回推。
維持與前端完全相同的複利慣例（有效月利率、月初投入、貸款用名目利率 /12），
這樣 PDF 報告上的數字會與網站畫面對得起來。

蒙地卡羅不在這裡重寫，run_mc() 會 import backend/monte_carlo/lambda_function.run_simulation。
那支會載入 numpy，所以延到 run_mc() 被呼叫時才 import：確定性試算與 test_engine_parity.py 不需要 numpy，
CI 才能用 runner 內建的 Python 直接對數字。
"""
from __future__ import annotations

import math
import os
import sys
from dataclasses import MISSING, dataclass, field
from typing import Optional

# 讓 report 套件可以直接重用 Lambda 引擎，不複製一份程式碼（實際 import 在 run_mc() 裡，原因見檔頭）
_MC_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "monte_carlo")
if _MC_DIR not in sys.path:
    sys.path.insert(0, _MC_DIR)

FAMILY_MULTIPLIERS = {1: 1.0, 2: 1.6, 3: 2.2, 4: 2.8, 5: 3.4, 6: 4.0}

# 與 components/simulator/MonteCarloTab.tsx 的 CRISIS_SCENARIOS 同步
CRISIS_SCENARIOS = {
    "none": {"name": "無突發崩盤", "events": []},
    "custom": {"name": "單次自訂崩盤", "events": []},
    "dotcom_2008": {"name": "千禧年雙重打擊（網路泡沫 + 金融海嘯）",
                    "events": [{"year": 0, "drop": 40}, {"year": 8, "drop": 50}]},
    "great_depression": {"name": "1929 經濟大恐慌（連跌三年）",
                         "events": [{"year": 0, "drop": 30}, {"year": 1, "drop": 25}, {"year": 2, "drop": 25}]},
    "covid_inflation": {"name": "新冠恐慌與通膨緊縮（短期雙跌）",
                        "events": [{"year": 0, "drop": 30}, {"year": 2, "drop": 25}]},
}


# ---------------------------------------------------------------------------
# 參數資料類別（欄位名稱刻意沿用前端 camelCase，方便直接吃網站的劇本 JSON）
# ---------------------------------------------------------------------------
def _checked_fields(cls, d: dict, where: str, optional: frozenset[str] = frozenset()) -> dict:
    """參數檔的一個區塊 → 只留 cls 認得的欄位，並檢查型別。

    曾經的問題：欄位是 null 時原樣塞進 dataclass，直到算到一半才在 engine 裡丟出看不懂的 TypeError
    （'>' not supported between 'NoneType' and 'int'）。現在：
    - 網站上本來就可以不填的欄位（TS 型別裡是選填，例如 housingParams.graceYears）是 null 時，當成沒寫，用預設值；
      網站的 JS 也把 null 當成 0（lib/calculator.ts 的 effectiveGraceYears）。
    - 其他欄位是 null、或數字欄位不是數字時，直接丟 ValueError 並寫出欄位名稱，讓操作的人修正參數檔。
      不默默套用預設值：房價、報酬率被換掉，PDF 會用錯的數字算出一份看起來很正常的報告。
    """
    if not isinstance(d, dict):
        raise ValueError(f"{where} 應該是一個物件（{{...}}），現在是 {type(d).__name__}")
    out = {}
    for name, f in cls.__dataclass_fields__.items():
        if name not in d:
            continue
        value = d[name]
        if value is None:
            if name in optional:
                continue
            raise ValueError(f"{where}.{name} 沒有填（是 null），請在參數檔填上這個欄位的值")
        expected = f.default if f.default is not MISSING else None
        if isinstance(expected, bool) or f.type in ("bool", bool):
            if not isinstance(value, bool):
                raise ValueError(f"{where}.{name} 應該是 true 或 false，現在是 {value!r}")
        elif isinstance(expected, (int, float)) or f.type in ("int", "float", int, float):
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(f"{where}.{name} 不是數字：{value!r}")
        elif isinstance(expected, str) or f.type in ("str", str):
            if not isinstance(value, str):
                raise ValueError(f"{where}.{name} 應該是文字，現在是 {value!r}")
        out[name] = value
    for name, f in cls.__dataclass_fields__.items():
        if name not in out and f.default is MISSING and f.default_factory is MISSING:
            raise ValueError(f"{where}.{name} 沒有填，這個欄位一定要有")
    return out


@dataclass
class CustomEvent:
    year: int
    name: str
    amount: float
    type: str = "one-time"  # one-time | interruption
    duration: int = 1
    isInsurable: bool = False

    # 網站 CustomEvent 的選填欄位：是 null 時用預設值
    OPTIONAL = frozenset({"type", "duration", "isInsurable"})


@dataclass
class BasicParams:
    currentAssets: float = 500_000
    monthlyIncome: float = 50_000
    monthlyExpense: float = 30_000
    monthlyInvestment: float = 15_000
    annualReturn: float = 7.0
    investmentYears: int = 30
    inflationRate: float = 2.0
    salaryGrowthRate: float = 3.0
    leverageAmount: float = 0.0
    leverageRate: float = 2.5
    leverageYears: int = 7
    leverageRecurYears: int = 0
    isLeverageEnabled: bool = False
    isEventsEnabled: bool = False
    customEvents: list[CustomEvent] = field(default_factory=list)
    frictionRate: float = 0.3
    isInsuranceEnabled: bool = False
    insurancePremium: float = 1_500
    isBankerEnabled: bool = False

    # 網站 BasicParams（lib/calculator.ts）裡的選填欄位，加上只有報告工具才有的 isLeverageEnabled：是 null 時用預設值
    OPTIONAL = frozenset({"leverageAmount", "leverageRate", "leverageYears", "leverageRecurYears", "isLeverageEnabled",
                          "isEventsEnabled", "customEvents", "frictionRate", "isInsuranceEnabled", "insurancePremium",
                          "isBankerEnabled"})

    @classmethod
    def from_dict(cls, d: dict) -> "BasicParams":
        d = dict(d or {})
        raw_events = d.pop("customEvents", None) or []
        if not isinstance(raw_events, list):
            raise ValueError("params.customEvents 應該是一個清單（[...]）")
        events = [CustomEvent(**_checked_fields(CustomEvent, e, f"params.customEvents[{i}]", CustomEvent.OPTIONAL))
                  for i, e in enumerate(raw_events)]
        p = cls(**_checked_fields(cls, d, "params", cls.OPTIONAL))
        p.customEvents = events
        return p


@dataclass
class HousingParams:
    initialCapital: float = 5_000_000
    housePrice: float = 15_000_000
    downPaymentPercent: float = 20
    loanRate: float = 2.1
    loanYears: int = 30
    monthlyRent: float = 18_000
    rentIncreaseRate: float = 2
    investReturn: float = 7
    maintenanceRate: float = 1
    houseAppreciationRate: float = 2
    yearsToCompare: int = 50
    graceYears: int = 0

    # 網站 HousingParams 只有寬限期是選填：null 當成沒寫（0 年），和網站一樣
    OPTIONAL = frozenset({"graceYears"})

    @classmethod
    def from_dict(cls, d: dict) -> "HousingParams":
        return cls(**_checked_fields(cls, d or {}, "housingParams", cls.OPTIONAL))


@dataclass
class MCParams:
    phase: str = "accumulation"  # accumulation | decumulation
    volatility: float = 15
    isScenarioEnabled: bool = False
    scenarioId: str = "custom"
    blackSwanYear: int = 5
    blackSwanDrop: float = 30
    isJumpEnabled: bool = False
    jumpProbability: float = 5
    jumpImpact: float = 20
    isDynamic: bool = False
    dynamicRatio: float = 20

    @classmethod
    def from_dict(cls, d: dict) -> "MCParams":
        return cls(**_checked_fields(cls, d or {}, "mcParams"))


# ---------------------------------------------------------------------------
# 基本工具
# ---------------------------------------------------------------------------
def annual_to_monthly_rate(annual_pct: float) -> float:
    """年化報酬率 → 有效月利率。貸款不要用這個（貸款是名目利率 /12）。

    與 calculator.ts 相同：-100% 以下一律當成 -100%（最多賠光本金），回傳 -1。
    不夾限時 Python 會算出複數（負數開 12 次方根），前端則是 NaN。
    """
    if annual_pct <= -100:
        return -1.0
    return (1 + annual_pct / 100) ** (1 / 12) - 1


# 月利率低於這個數字時，本息攤還改用 0% 的算法（本金 ÷ 月數）。和 lib/calculator.ts 的 MIN_AMORTIZING_MONTHLY_RATE、
# lib/montecarlo.ts 同一個數字。曾經的問題：利率小到 1 + r 在浮點數裡等於 1（例如 1e-14%）時，(1 + r) ** n - 1 是 0，
# 這裡直接 ZeroDivisionError；再大一點則是 1 + r 被捨入，算出來差一成。年利率約 0.0000012%，輸入框打不出來。
MIN_AMORTIZING_MONTHLY_RATE = 1e-9


def monthly_loan_payment(principal: float, annual_rate_pct: float, years: int) -> float:
    if principal <= 0 or years <= 0:
        return 0.0
    r = annual_rate_pct / 100 / 12
    n = years * 12
    if not r >= MIN_AMORTIZING_MONTHLY_RATE:  # 0%（或 NaN）、或小到年金公式會除以 0：只還本金
        return principal / n
    power = (1 + r) ** n
    return principal * r * power / (power - 1)


def family_multiplier(year: int, life_stages: list[dict]) -> float:
    if not life_stages:
        return 1.0
    for stage in life_stages:
        if year <= stage["endYear"]:
            return FAMILY_MULTIPLIERS.get(stage["familySize"], 1.0)
    return FAMILY_MULTIPLIERS.get(life_stages[-1]["familySize"], 1.0)


def format_twd(amount: float) -> str:
    """與前端 formatTWD 相同：≥1 億顯示「億」、≥1 萬顯示「萬」。"""
    if abs(amount) < 0.5:
        return "0"
    if abs(amount) >= 1e8:
        return f"{amount / 1e8:.2f} 億"
    if abs(amount) >= 1e4:
        return f"{amount / 1e4:.1f} 萬"
    return f"{round(amount):,}"


# ---------------------------------------------------------------------------
# 複利試算（calculateProjection）
# ---------------------------------------------------------------------------
def calculate_projection(p: BasicParams) -> list[dict]:
    actual_friction = p.frictionRate if p.isBankerEnabled else 0.0
    effective_return = max(0.0, p.annualReturn - actual_friction)
    monthly_rate = annual_to_monthly_rate(effective_return)

    lev_amount = p.leverageAmount if p.isLeverageEnabled else 0.0
    lev_years = p.leverageYears if p.isLeverageEnabled else 0
    lev_rate = p.leverageRate if p.isLeverageEnabled else 0.0
    lev_recur = p.leverageRecurYears if p.isLeverageEnabled else 0

    loan_principal = lev_amount if lev_years > 0 else 0.0
    loan_monthly_rate = lev_rate / 100 / 12
    assets = p.currentAssets + loan_principal
    total_invested = p.currentAssets
    payment = monthly_loan_payment(loan_principal, lev_rate, lev_years)
    remaining_loan = loan_principal

    data = [{
        "year": 0,
        "assets": round(assets - remaining_loan),
        "realAssets": round(assets - remaining_loan),
        "invested": round(total_invested),
        "returns": 0,
        "portfolioValue": round(assets),
        "loanBalance": round(remaining_loan),
        "eventImpact": 0,
    }]

    insurance = p.insurancePremium if (p.isBankerEnabled and p.isInsuranceEnabled) else 0.0

    for year in range(1, p.investmentYears + 1):
        is_recur = lev_recur > 0 and year > 1 and (year - 1) % lev_recur == 0
        if is_recur and loan_principal > 0 and remaining_loan < loan_principal:
            assets += loan_principal - remaining_loan
            remaining_loan = loan_principal

        adjusted_investment = p.monthlyInvestment * (1 + p.salaryGrowthRate / 100) ** (year - 1)

        for _ in range(12):
            loan_payment = 0.0
            if remaining_loan > 0:
                interest = remaining_loan * loan_monthly_rate
                principal_paid = min(max(0.0, payment - interest), remaining_loan)
                loan_payment = interest + principal_paid
                remaining_loan -= principal_paid
            assets = assets * (1 + monthly_rate) + adjusted_investment - loan_payment - insurance
            total_invested += adjusted_investment

        event_total = 0.0
        if p.isEventsEnabled:
            for ev in p.customEvents:
                if ev.type in (None, "one-time"):
                    active = ev.year == year
                elif ev.type == "interruption":
                    active = ev.year <= year < ev.year + (ev.duration or 1)
                else:
                    active = False
                if not active:
                    continue
                impact = ev.amount
                if ev.type == "interruption" and p.isBankerEnabled and p.isInsuranceEnabled and ev.isInsurable:
                    impact = 0.0
                event_total += impact
            assets += event_total
            total_invested += event_total

        discount = (1 + p.inflationRate / 100) ** year
        net = assets - remaining_loan
        data.append({
            "year": year,
            "assets": round(net),
            "realAssets": round(net / discount),
            "invested": round(total_invested),
            "returns": round(net - total_invested),
            "portfolioValue": round(assets),
            "loanBalance": round(remaining_loan),
            "eventImpact": event_total,
        })
    return data


def calculate_fire_year(p: BasicParams, life_stages: list[dict]) -> Optional[int]:
    """4% 法則：淨資產 × 4% ≥ 通膨與家庭規模調整後的年支出。

    回傳 0 代表現在（第 0 年）就已達成；100 年內達不到回傳 None。與 calculateFIREAge 相同。
    """
    yearly_expense = p.monthlyExpense * 12
    long = BasicParams(**{**p.__dict__, "investmentYears": 100})
    for point in calculate_projection(long):
        mult = family_multiplier(point["year"], life_stages)
        adjusted = yearly_expense * mult * (1 + p.inflationRate / 100) ** point["year"]
        if point["assets"] * 0.04 >= adjusted:
            return point["year"]
    return None


# ---------------------------------------------------------------------------
# 租屋 vs 買房（calculateHousingCompare）
# ---------------------------------------------------------------------------
def _remaining_loan_balance(principal, annual_rate_pct, total_years, years_paid):
    r = annual_rate_pct / 100 / 12
    n = total_years * 12
    paid = years_paid * 12
    if not r >= MIN_AMORTIZING_MONTHLY_RATE:  # 0% 或小到年金公式會除以 0
        return principal * (1 - paid / n)
    f1 = (1 + r) ** n
    f2 = (1 + r) ** paid
    return principal * (f1 - f2) / (f1 - 1)


def effective_grace_years(loan_years, grace_years=0) -> int:
    """與 calculator.ts 的 effectiveGraceYears 相同：取整數年，介於 0 到「貸款年限 − 1」。
    至少留 1 年攤還，否則寬限期一結束貸款就到期，本金會從試算裡消失。"""
    limit = loan_years - 1
    if not (grace_years > 0) or not (limit > 0):
        return 0
    return math.floor(min(grace_years, limit))


def monthly_mortgage_label(grace_years: int) -> str:
    """每月房貸那個數字的標籤，和網站買房分頁的數字卡（app/simulator/page.tsx）同一句話。
    grace_years 用試算實際採用的寬限年數（effective_grace_years 的結果）。
    曾經的問題：PDF 一律印「寬限期後每月房貸」，連沒有寬限期（0 年）的報告也這樣寫，讀的人會以為有寬限期。"""
    return "每月房貸（寬限期後）" if grace_years > 0 else "每月房貸"


def calculate_housing_compare(h: HousingParams) -> list[dict]:
    down = h.housePrice * h.downPaymentPercent / 100
    loan = h.housePrice - down
    grace = effective_grace_years(h.loanYears, h.graceYears)
    years_after_grace = max(1, h.loanYears - grace)
    mortgage_after_grace = monthly_loan_payment(loan, h.loanRate, years_after_grace)
    interest_only = loan * (h.loanRate / 100 / 12)
    m_rate = annual_to_monthly_rate(h.investReturn)

    rent_assets = h.initialCapital
    rent_cum = 0.0
    rent = h.monthlyRent
    buy_extra = h.initialCapital - down
    buy_cum = down
    house_value = h.housePrice

    data = [{
        "year": 0,
        "rentNetWorth": round(rent_assets),
        "buyNetWorth": round(house_value + buy_extra - loan),
        "rentCumCost": 0,
        "buyCumCost": round(down),
    }]
    for year in range(1, h.yearsToCompare + 1):
        maintenance = house_value * h.maintenanceRate / 100
        for _ in range(12):
            if year <= grace:
                mortgage = interest_only
            elif year <= h.loanYears:
                mortgage = mortgage_after_grace
            else:
                mortgage = 0.0
            buy_cost = mortgage + maintenance / 12
            rent_cost = rent
            budget = max(buy_cost, rent_cost)
            rent_assets = rent_assets * (1 + m_rate) + (budget - rent_cost)
            rent_cum += rent_cost
            buy_extra = buy_extra * (1 + m_rate) + (budget - buy_cost)
            buy_cum += buy_cost
        rent *= 1 + h.rentIncreaseRate / 100
        house_value *= 1 + h.houseAppreciationRate / 100

        if year <= grace:
            remaining = loan
        elif year < h.loanYears:
            remaining = _remaining_loan_balance(loan, h.loanRate, years_after_grace, year - grace)
        else:
            remaining = 0.0
        data.append({
            "year": year,
            "rentNetWorth": round(rent_assets),
            "buyNetWorth": round(house_value + buy_extra - remaining),
            "rentCumCost": round(rent_cum),
            "buyCumCost": round(buy_cum),
        })
    return data


def housing_crossover_year(rows: list[dict]) -> Optional[int]:
    """買房淨資產第一次追過租屋的年份（黃金交叉）。從未追過回傳 None。"""
    for row in rows[1:]:
        if row["buyNetWorth"] > row["rentNetWorth"]:
            return row["year"]
    return None


# ---------------------------------------------------------------------------
# 目標回推（GoalPlanner）
# ---------------------------------------------------------------------------
def project_goal_fv(initial, monthly, annual_pct, months, salary_growth=0.0):
    r = annual_to_monthly_rate(annual_pct)
    assets = initial
    for m in range(months):
        assets = assets * (1 + r) + monthly * (1 + salary_growth / 100) ** (m // 12)
    return assets


def required_monthly_investment(target, years, annual_pct, initial, salary_growth=0.0):
    if years <= 0:
        return 0
    months = years * 12
    from_principal = project_goal_fv(initial, 0, annual_pct, months, salary_growth)
    if from_principal >= target:
        return 0
    per_unit = project_goal_fv(0, 1, annual_pct, months, salary_growth)
    return round((target - from_principal) / per_unit)


def required_return(target, years, monthly, initial, salary_growth=0.0):
    if years <= 0:
        return None
    months = years * 12
    fv = lambda pct: project_goal_fv(initial, monthly, pct, months, salary_growth)  # noqa: E731
    if fv(0) >= target:
        return 0.0
    if fv(100) < target:
        return None
    lo, hi = 0.0, 100.0
    for _ in range(60):
        mid = (lo + hi) / 2
        v = fv(mid)
        if abs(v - target) < 100:
            return round(mid, 2)
        if v > target:
            hi = mid
        else:
            lo = mid
    return round((lo + hi) / 2, 2)


def required_years(target, monthly, annual_pct, initial, salary_growth=0.0):
    if initial >= target:
        return 0.0
    fv = lambda months: project_goal_fv(initial, monthly, annual_pct, months, salary_growth)  # noqa: E731
    lo, hi = 0, 100 * 12
    if fv(hi) < target:
        return None
    while lo < hi:
        mid = (lo + hi) // 2
        if fv(mid) >= target:
            hi = mid
        else:
            lo = mid + 1
    return round(lo / 12, 1)


# ---------------------------------------------------------------------------
# 蒙地卡羅 payload（與 app/simulator/page.tsx runMonteCarlo 相同的組法）
# ---------------------------------------------------------------------------
def build_mc_payload(p: BasicParams, mc: MCParams, life_stages: list[dict],
                     scenario_id: Optional[str] = None, black_swan_year: Optional[int] = None) -> dict:
    sid = scenario_id if scenario_id is not None else mc.scenarioId
    start = black_swan_year if black_swan_year is not None else mc.blackSwanYear
    events: list[dict] = []
    if sid != "none" and start > 0:
        if sid == "custom":
            events = [{"year": start, "drop": mc.blackSwanDrop}]
        else:
            events = [{"year": start + ev["year"], "drop": ev["drop"]}
                      for ev in CRISIS_SCENARIOS.get(sid, {"events": []})["events"]]
        events = [ev for ev in events if 1 <= ev["year"] <= p.investmentYears]

    friction_adjusted = max(0.0, p.annualReturn - p.frictionRate) if p.isBankerEnabled else p.annualReturn
    insurance = p.insurancePremium if (p.isBankerEnabled and p.isInsuranceEnabled) else 0.0
    lev = p.isLeverageEnabled
    return {
        "initialAssets": p.currentAssets,
        "monthlyContribution": p.monthlyInvestment if mc.phase == "accumulation" else 0,
        "monthlyWithdrawal": p.monthlyExpense if mc.phase == "decumulation" else 0,
        "monthlyInsurance": insurance,
        "years": p.investmentYears,
        "expectedReturn": friction_adjusted,
        "volatility": mc.volatility,
        "inflationMean": p.inflationRate,
        "blackSwanEvents": events,
        "jumpProbability": mc.jumpProbability if mc.isJumpEnabled else 0,
        "jumpImpact": mc.jumpImpact,
        "isDynamic": mc.isDynamic,
        "dynamicRatio": mc.dynamicRatio,
        "lifeStages": life_stages,
        "salaryGrowthRate": p.salaryGrowthRate,
        "leverageAmount": p.leverageAmount if lev else 0,
        "leverageRate": p.leverageRate if lev else 0,
        "leverageYears": p.leverageYears if lev else 0,
        "leverageRecurYears": p.leverageRecurYears if lev else 0,
    }


def run_mc(payload: dict, seed: Optional[int] = None) -> dict:
    from lambda_function import run_simulation  # 延遲載入：只有蒙地卡羅需要 numpy

    return run_simulation(payload, seed=seed)
