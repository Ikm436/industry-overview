"""Saves the monthly metal prices the web page needs as prices.js. Run it once a month: python web/build_prices.py"""
import csv
import io
import json
import re
from pathlib import Path

import openpyxl
import requests

PAGE = "https://www.worldbank.org/en/research/commodity-markets"  # the file's own address changes, so find it on this page
COLUMNS = {  # our name: the World Bank's column
    "gold": "Gold", "copper": "Copper", "iron ore": "Iron ore, cfr spot", "aluminium": "Aluminum", "nickel": "Nickel", "zinc": "Zinc", "silver": "Silver",
}
MONTHS = 120  # the price strips use the last ten years
FIRST = {"iron ore": "2008M12"}  # before this, iron ore was sold at a price fixed once a year
LEVELS = Path(__file__).with_name("price_levels.csv")
OUTPUT = Path(__file__).with_name("prices.js")


def download(address):
    response = requests.get(address, timeout=60)
    response.raise_for_status()  # stop here if the download failed
    return response


def build():
    link = re.search(r'https://[^"]*CMO-Historical-Data-Monthly\.xlsx', download(PAGE).text)
    if not link:
        raise SystemExit(f"Can't find the monthly prices file on {PAGE}")
    book = openpyxl.load_workbook(io.BytesIO(download(link.group()).content), read_only=True)
    rows = list(book["Monthly Prices"].iter_rows(values_only=True))
    names = next(row for row in rows if "Gold" in row)
    months = [row for row in rows if re.fullmatch(r"\d{4}M\d{2}", str(row[0]))]  # months look like 2026M11
    with LEVELS.open(encoding="utf-8") as file:
        levels = {row["metal"].lower(): row for row in csv.DictReader(file)}

    lines, histories = [], []
    for commodity, column in COLUMNS.items():
        place = names.index(column)
        first = FIRST.get(commodity, "1990M01")
        history = [{"month": row[0].replace("M", "-"), "price": row[place]} for row in months if row[0] >= first]
        gaps = [row["month"] for row in history if not isinstance(row["price"], (int, float))]
        if gaps:
            raise SystemExit(f"No {commodity} price for {', '.join(gaps)}")  # never guess a missing price
        level = levels[commodity]
        lines.append(json.dumps({
            "commodity": commodity,
            "mid_cycle": float(level["mid_cycle"]), "mid_cycle_source": level["mid_cycle_source"],
            "bad_price": float(level["bad_price"]), "bad_price_set_by": level["bad_price_set_by"],
            "prices": history[-MONTHS:],
        }))
        histories.append(json.dumps({"commodity": commodity, "prices": history}))
    return (
        "// Made by build_prices.py, don't edit by hand. Prices run from the oldest month to the newest\n"
        "// Prices: World Bank Commodity Price Data (The Pink Sheet), CC BY 4.0. Mid-cycle and bad prices: price_levels.csv\n"
        "const PRICES = [\n" + ",\n".join(lines) + "\n];\n"
        "\n// The same prices from January 1990, or December 2008 for iron ore\n"
        "const HISTORY = [\n" + ",\n".join(histories) + "\n];\n"
    )


if __name__ == "__main__":
    OUTPUT.write_text(build(), encoding="utf-8")
