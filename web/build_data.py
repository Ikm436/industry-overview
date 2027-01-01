"""Saves the figures the web page needs as data.js. Run it after updating mining_data: python web/build_data.py"""
import csv
import json
import re
from datetime import date, datetime
from pathlib import Path

import mining_data
from mining_data import about, covenant_limits, customer_locations, load, markets, mines

METRICS = ["revenue", "ebitda", "ebitda_margin", "net_debt", "revenue_share", "revenue_share_calculated", "production", "total_debt", "net_debt_calculated", "net_debt_calculated_to_ebitda", "capex", "operating_cash_flow"]
DEBT_LIMITS = ["net debt to EBITDA", "debt to EBITDA", "leverage ratio"]  # Evolution calls its limit a leverage ratio
DEBT_DUE = ["debt_due_1y", "debt_due_1_to_5y", "debt_due_after_5y", "cash", "undrawn_facilities"]
LENDING_TERMS = Path(mining_data.__file__).with_name("lending_terms.csv")  # lending_terms() gives the text, but only the file has its date and notes
MILLIONS = {"million": 1, "thousand": 1 / 1000}  # customer locations come in the unit each company reports in, but revenue is always in millions
SOLD = re.compile(r"sold (?:on )?(\d{1,2} \w+ \d{4})")  # finds "sold on 1 December 2025" in the notes
UP_FRONT = re.compile(r"Includes (\d+) paid up front by .+? for future (\w+)")  # finds "Includes 1000 paid up front by Royal Gold for future gold" in the notes
OUTPUT = Path(__file__).with_name("data.js")


def debt_due():
    """One entry per miner for its newest year: what it owes and when, what it has to pay with, and its newest refinancing."""
    rows = load(metric=DEBT_DUE, asset="group")
    years = {}
    for row in rows:
        years[row["ticker"]] = max(row["fiscal_year"], years.get(row["ticker"], 0))
    newest = {}
    for row in rows:
        ticker = row["ticker"]
        if row["fiscal_year"] == years[ticker]:
            miner = newest.setdefault(ticker, {"ticker": ticker, "year": years[ticker], "year_end": row["period_end"]})
            miner[row["metric"]] = {"value": row["std_value"], "unit": row["std_unit"], "note": row["notes"]}
    with LENDING_TERMS.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            if row["field"] == "refinancing":
                newest[row["ticker"]]["refinancing"] = {"text": row["text"], "date": row["as_of"], "note": row["notes"]}
    return list(newest.values())


def build(today):
    rows = load(metric=METRICS, asset="group")  # "group" = whole company, not one mine
    lines = [
        json.dumps({
            "ticker": row["ticker"], "commodity": row["commodity"], "year": row["fiscal_year"], "metric": row["metric"],
            "value": row["std_value"], "unit": row["std_unit"], "warning": row["ratio_warning"],
        })
        for row in rows
    ]
    up_front = [
        {"ticker": row["ticker"], "year": row["fiscal_year"], "value": int(found[1]) * MILLIONS[row["unit"]], "metal": found[2]}
        for row in rows if row["metric"] == "operating_cash_flow" and (found := UP_FRONT.search(row["notes"]))
    ]
    descriptions, locations, places, limits = {}, {}, {}, []
    for ticker in sorted({row["ticker"] for row in rows}):
        descriptions[ticker] = about(ticker)
        locations[ticker] = [
            {"year": row["fiscal_year"], "name": row["location"], "value": row["value"] * MILLIONS[row["unit"]]} for row in customer_locations(ticker)
        ]
        places[ticker] = [
            {key: row[key] for key in ("mine", "region", "country", "commodity", "share", "latitude", "longitude")} for row in mines(ticker)
        ]
        limits += [
            {key: row[key] for key in ("ticker", "measure", "limit", "applies_from", "status", "notes")} for row in covenant_limits(ticker) if row["measure"] in DEBT_LIMITS
        ]
    limits.sort(key=lambda row: row["applies_from"])  # a blank date is the oldest, and sorts first
    metals = [
        {key: row[key] for key in ("commodity", "output", "output_unit", "price", "price_unit", "price_month", "value")}
        for row in markets()
    ]
    costs, sales = [], {}
    for row in load(metric=["unit_cost", "realised_price", "production"], asset="group"):
        for day in SOLD.findall(row["notes"]):
            sales[row["ticker"], row["commodity"]] = datetime.strptime(day, "%d %B %Y").date().isoformat()  # the newest one stays
        if row["metric"] != "production" and row["std_value"] is not None:
            costs.append(json.dumps({
                "ticker": row["ticker"], "commodity": row["commodity"], "year": row["fiscal_year"], "year_end": row["period_end"], "metric": row["metric"],
                "value": row["std_value"], "unit": row["std_unit"], "cost_basis": row["cost_basis"], "note": row["notes"],
            }, ensure_ascii=False))
    sold = [{"ticker": ticker, "commodity": commodity, "date": day} for (ticker, commodity), day in sales.items()]
    return "// Made by build_data.py, don't edit by hand. Rows run from the oldest year to the newest\nconst DATA = [\n" + ",\n".join(lines) + "\n];\n" + (
        "\n// What each company does, in words\n"
        f"const ABOUT = {json.dumps(descriptions, indent=2, ensure_ascii=False)};\n"
        "\n// Revenue by where the customers are. An empty list if the company doesn't publish it\n"
        f"const LOCATIONS = {json.dumps(locations, indent=2, ensure_ascii=False)};\n"
        "\n// The main mines, up to 8 per company\n"
        f"const MINES = {json.dumps(places, indent=2, ensure_ascii=False)};\n"
        "\n// Each metal's world output, price, and the two multiplied together (value, in US$ billion). Biggest first\n"
        f"const MARKETS = {json.dumps(metals, indent=2, ensure_ascii=False)};\n"
        "\n// The most debt lenders allow, as a multiple of EBITDA. Oldest first. A limit of null means the filing doesn't make it clear\n"
        f"const LIMITS = {json.dumps(limits, indent=2, ensure_ascii=False)};\n"
        "\n// What it costs each miner to produce a metal, and the price it got. Only compare costs with the same cost_basis\n"
        "const COSTS = [\n" + ",\n".join(costs) + "\n];\n"
        "\n// When a miner last sold a mine, if the notes give a date\n"
        f"const SALES = {json.dumps(sold, indent=2)};\n"
        "\n// Money paid up front for metal a miner hasn't produced yet, in millions. It's counted in operating_cash_flow\n"
        f"const UP_FRONT = {json.dumps(up_front, indent=2)};\n"
        "\n// What each miner owes and when, in its newest year. A value of null means it isn't published\n"
        f"const DEBT_DUE = {json.dumps(debt_due(), indent=2, ensure_ascii=False)};\n"
        "\n// The day this file was made. It decides which lenders' limits still count\n"
        f"const BUILD_DATE = {json.dumps(today)};\n"
    )


if __name__ == "__main__":
    OUTPUT.write_text(build(date.today().isoformat()), encoding="utf-8")
