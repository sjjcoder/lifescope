"""
參數檔（order.json）讀進來時的檢查，與 PDF「每月房貸」標籤的規則。

只用標準函式庫與 engine.py 的確定性部分，不需要 numpy／matplotlib／reportlab，CI 直接用 runner 內建的 python3 跑：
    python test_order_input.py
"""
from __future__ import annotations

import copy
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from engine import (BasicParams, HousingParams, MCParams, calculate_housing_compare,  # noqa: E402
                    effective_grace_years, monthly_mortgage_label)

with open(os.path.join(HERE, "sample_order.json"), encoding="utf-8") as f:
    ORDER = json.load(f)


def housing(**changes) -> dict:
    h = copy.deepcopy(ORDER["housingParams"])
    h.update(changes)
    return h


class GraceYearsNull(unittest.TestCase):
    # 曾經的問題：graceYears 是 null 時，算到 effective_grace_years 才丟出
    # TypeError: '>' not supported between instances of 'NoneType' and 'int'。網站把 null 當成 0（沒有寬限期）。
    def test_null_grace_years_means_no_grace_period(self):
        hp = HousingParams.from_dict(housing(graceYears=None))
        self.assertEqual(hp.graceYears, 0)
        rows = calculate_housing_compare(hp)
        self.assertEqual(len(rows), ORDER["housingParams"]["yearsToCompare"] + 1)
        self.assertEqual(rows, calculate_housing_compare(HousingParams.from_dict(housing(graceYears=0))))

    def test_missing_grace_years_still_works(self):
        h = housing()
        del h["graceYears"]
        self.assertEqual(HousingParams.from_dict(h).graceYears, 0)


class RequiredFieldsNull(unittest.TestCase):
    # 曾經的問題：房價、利率、報酬率這些欄位是 null 時，丟出看不懂的 TypeError（還得自己追是哪一行）。
    # 現在丟 ValueError 並寫出是哪一個欄位；不默默換成預設值，免得 PDF 用錯的房價算出一份看起來正常的報告。
    def assert_names(self, fn, field_name):
        with self.assertRaises(ValueError) as ctx:
            fn()
        self.assertIn(field_name, str(ctx.exception))

    def test_housing_fields(self):
        for name in ("housePrice", "loanRate", "loanYears", "monthlyRent"):
            self.assert_names(lambda: HousingParams.from_dict(housing(**{name: None})), f"housingParams.{name}")
        self.assert_names(lambda: HousingParams.from_dict(housing(housePrice="1200萬")), "housingParams.housePrice")

    def test_basic_and_mc_fields(self):
        for name in ("annualReturn", "monthlyExpense", "investmentYears"):
            params = dict(ORDER["params"], **{name: None})
            self.assert_names(lambda: BasicParams.from_dict(params), f"params.{name}")
        self.assert_names(lambda: MCParams.from_dict(dict(ORDER["mcParams"], volatility=None)), "mcParams.volatility")
        self.assert_names(lambda: MCParams.from_dict(dict(ORDER["mcParams"], isDynamic="yes")), "mcParams.isDynamic")

    def test_life_events(self):
        params = copy.deepcopy(ORDER["params"])
        params["customEvents"][0]["amount"] = None
        self.assert_names(lambda: BasicParams.from_dict(params), "params.customEvents[0].amount")
        params["customEvents"][0] = {"name": "沒有年份", "amount": -1}
        self.assert_names(lambda: BasicParams.from_dict(params), "params.customEvents[0].year")

    def test_optional_fields_that_are_null_use_the_default(self):
        params = dict(ORDER["params"], frictionRate=None, isBankerEnabled=None, leverageAmount=None)
        p = BasicParams.from_dict(params)
        self.assertEqual(p.frictionRate, 0.3)
        self.assertFalse(p.isBankerEnabled)
        self.assertEqual(p.leverageAmount, 0.0)
        events = copy.deepcopy(ORDER["params"]["customEvents"])
        events[0]["duration"] = None
        p = BasicParams.from_dict(dict(ORDER["params"], customEvents=events))
        self.assertEqual(p.customEvents[0].duration, 1)

    def test_the_sample_order_still_loads(self):
        p = BasicParams.from_dict(ORDER["params"])
        self.assertEqual(len(p.customEvents), 2)
        HousingParams.from_dict(ORDER["housingParams"])
        MCParams.from_dict(ORDER["mcParams"])


class MortgageLabel(unittest.TestCase):
    # 曾經的問題：PDF 一律印「寬限期後每月房貸」，連寬限期 0 年（sample_order.json 就是）也這樣寫。網站只有實際有寬限期時才加。
    def test_label_follows_the_grace_years_actually_used(self):
        self.assertEqual(monthly_mortgage_label(0), "每月房貸")
        self.assertEqual(monthly_mortgage_label(3), "每月房貸（寬限期後）")
        # 寬限期以整年計算：輸入 0.5 年，實際用 0 年
        self.assertEqual(monthly_mortgage_label(effective_grace_years(30, 0.5)), "每月房貸")
        self.assertEqual(monthly_mortgage_label(effective_grace_years(30, 2.5)), "每月房貸（寬限期後）")

    def test_pdf_uses_the_label_function(self):
        with open(os.path.join(HERE, "pdf.py"), encoding="utf-8") as f:
            source = f.read()
        self.assertIn('monthly_mortgage_label(h["grace_years"])', source)
        self.assertNotIn('"寬限期後每月房貸"', source)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    unittest.main(verbosity=2)
