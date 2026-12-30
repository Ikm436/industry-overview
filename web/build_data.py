"""Saves the figures the web page needs as data.js. Run it after updating mining_data: python web/build_data.py"""
import json
from pathlib import Path

from mining_data import load

METRICS = ["revenue", "ebitda", "ebitda_margin", "net_debt", "revenue_share", "revenue_share_calculated", "production"]
OUTPUT = Path(__file__).with_name("data.js")


def build():
    rows = load(metric=METRICS, asset="group")  # "group" = whole company, not one mine
    lines = [
        json.dumps({
            "ticker": row["ticker"], "commodity": row["commodity"], "year": row["fiscal_year"], "metric": row["metric"],
            "value": row["std_value"], "unit": row["std_unit"], "warning": row["ratio_warning"],
        })
        for row in rows
    ]
    return "// Made by build_data.py, don't edit by hand. Rows run from the oldest year to the newest\nconst DATA = [\n" + ",\n".join(lines) + "\n];\n"


if __name__ == "__main__":
    OUTPUT.write_text(build(), encoding="utf-8")
