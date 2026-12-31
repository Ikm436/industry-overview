"""Saves the figures the web page needs as data.js. Run it after updating mining_data: python web/build_data.py"""
import json
from pathlib import Path

import mining_data
from mining_data import about, customer_locations, load, mines

METRICS = ["revenue", "ebitda", "ebitda_margin", "net_debt", "revenue_share", "revenue_share_calculated", "production"]
MILLIONS = {"million": 1, "thousand": 1 / 1000}  # customer locations come in the unit each company reports in, but revenue is always in millions
OUTPUT = Path(__file__).with_name("data.js")


def build():
    rows = load(metric=METRICS, asset="group")  # "group" = whole company, not one mine
    rows.sort(key=lambda row: (row["ticker"], row["fiscal_year"]))  # app.js needs oldest to newest, and a few arrive out of order
    lines = [
        json.dumps({
            "ticker": row["ticker"], "commodity": row["commodity"], "year": row["fiscal_year"], "metric": row["metric"],
            "value": row["std_value"], "unit": row["std_unit"], "warning": row["ratio_warning"],
        })
        for row in rows
    ]
    descriptions, locations, places = {}, {}, {}
    for ticker in sorted({row["ticker"] for row in rows}):
        descriptions[ticker] = about(ticker)
        locations[ticker] = [
            {"year": row["fiscal_year"], "name": row["location"], "value": row["value"] * MILLIONS[row["unit"]]} for row in customer_locations(ticker)
        ]
        places[ticker] = [
            {key: row[key] for key in ("mine", "region", "country", "commodity", "share", "latitude", "longitude")} for row in mines(ticker)
        ]
    # shortcut: an empty list until mining_data has markets(), then import it like the others
    markets = [
        {key: row[key] for key in ("commodity", "output", "output_unit", "price", "price_unit", "price_month", "value")}
        for row in getattr(mining_data, "markets", list)() if row["value"]
    ]
    return "// Made by build_data.py, don't edit by hand. Rows run from the oldest year to the newest\nconst DATA = [\n" + ",\n".join(lines) + "\n];\n" + (
        "\n// What each company does, in words\n"
        f"const ABOUT = {json.dumps(descriptions, indent=2, ensure_ascii=False)};\n"
        "\n// Revenue by where the customers are. An empty list if the company doesn't publish it\n"
        f"const LOCATIONS = {json.dumps(locations, indent=2, ensure_ascii=False)};\n"
        "\n// The main mines, up to 8 per company\n"
        f"const MINES = {json.dumps(places, indent=2, ensure_ascii=False)};\n"
        "\n// Each metal's world output, price, and the two multiplied together (value, in US$ billion). Biggest first\n"
        f"const MARKETS = {json.dumps(markets, indent=2, ensure_ascii=False)};\n"
    )


if __name__ == "__main__":
    OUTPUT.write_text(build(), encoding="utf-8")
