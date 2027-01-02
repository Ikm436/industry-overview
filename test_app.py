"""Run: .venv/bin/python -m pytest"""
import json
import re
import runpy
import shutil
import subprocess

import mining_data
import pyarrow as pa
import pytest
from mining_data import load
from streamlit.testing.v1 import AppTest


def open_page():
    page = AppTest.from_file("app.py", default_timeout=30).run()
    assert not page.exception, page.exception[0].message
    return page


def chart_data(chart):  # the table behind a chart
    return pa.ipc.open_stream(chart.proto.datasets[0].data.data).read_pandas()


def test_table_of_margins():
    _, industry = open_page().tabs
    table = industry.dataframe[0].value
    fortescue = table[(table["ticker"] == "FMG") & (table["fiscal_year"] == 2026)]
    assert fortescue["std_value"].iloc[0] == pytest.approx(50.9, abs=0.05)


def test_newest_year_only():
    _, industry = open_page().tabs
    table = industry.dataframe[0].value
    assert len(table) == 25 and table["ticker"].is_unique
    assert table.set_index("ticker")["fiscal_year"]["BHP"] == 2026


def test_table_is_only_on_the_industry_tab():
    company_tab, industry_tab = open_page().tabs
    assert (company_tab.label, industry_tab.label) == ("Company", "Industry")
    assert not [t for t in company_tab.dataframe if "ratio_warning" in t.value]
    assert len(industry_tab.dataframe) == 1


def test_pick_a_company():
    page = open_page()
    page.tabs[0].selectbox[0].select("FMG").run()
    assert not page.exception, page.exception[0].message
    assert page.tabs[0].caption[0].value == "FY26 revenue USD 17.0bn"


def test_dropdown_has_every_company_in_the_data():
    names = open_page().tabs[0].selectbox[0].options
    assert len(names) == len({row["ticker"] for row in load()})  # test_every_company picks each ticker, so a wrong one fails there
    assert "Barrick Mining" in names  # names, not tickers


def test_dropdown_has_every_commodity_in_the_data():
    _, industry = open_page().tabs
    in_data = {row["commodity"] for row in load()} - {"group"}  # "group" means the whole company
    assert {name.lower() for name in industry.selectbox[0].options} == in_data


def test_chart_of_revenue_and_ebitda():
    page = open_page()
    page.tabs[0].selectbox[0].select("BHP").run()
    chart = page.tabs[0].get("arrow_vega_lite_chart")[1]
    bars = chart_data(chart)
    assert set(bars["year"]) == {"FY24", "FY25", "FY26"} and len(bars) == 6  # newest 3 years x 2 measures
    newest = bars[bars["year"] == "FY26"].set_index("name")["billions"]
    assert newest.to_dict() == {"Revenue": 58.76, "EBITDA": 32.947}


def test_chart_of_output_by_company():
    page = open_page()
    page.tabs[1].selectbox[0].select("iron ore").run()
    [chart] = page.tabs[1].get("arrow_vega_lite_chart")
    bars = chart_data(chart)
    assert len(bars) == 7  # one bar for each iron ore producer
    assert bars.set_index("ticker")["std_value"]["VALE"] == pytest.approx(336.1)


def test_every_commodity_can_be_picked():
    page = open_page()
    for commodity in {row["commodity"] for row in load()} - {"group"}:
        page.tabs[1].selectbox[0].select(commodity).run()
        assert not page.exception, commodity


def test_output_chart_shows_the_unit():
    page = open_page()
    for commodity, unit in [("iron ore", "Mt"), ("gold", "koz"), ("uranium", "t")]:
        page.tabs[1].selectbox[0].select(commodity).run()
        [chart] = page.tabs[1].get("arrow_vega_lite_chart")
        assert json.loads(chart.proto.spec)["encoding"]["y"]["title"] == unit


def test_company_without_a_figure_is_left_out():
    page = open_page()
    page.tabs[1].selectbox[0].select("gold").run()
    [chart] = page.tabs[1].get("arrow_vega_lite_chart")
    bars = chart_data(chart)
    assert "SFR" not in set(bars["ticker"])


def test_company_chart_shows_the_currency():
    page = open_page()
    for ticker, currency in [("BHP", "USD billion"), ("NST", "AUD billion"), ("KIO", "ZAR billion")]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert currency in [caption.value for caption in page.tabs[0].caption]


def test_margins_are_ranked_best_first():
    page = open_page()
    [ranking] = page.tabs[1].dataframe
    assert ranking.value["std_value"].is_monotonic_decreasing
    assert "ratio_warning" in ranking.value  # some margins are not a fair comparison


def test_summary_sentence():
    page = open_page()
    for ticker, summary in [
        ("BHP", "Revenue rose 15% in FY26, and EBITDA margin rose from 51% to 56%"),
        ("CIA", "Revenue rose 10% in FY26, and EBITDA margin fell from 29% to 28%"),
        ("FMG", "Revenue rose 9% in FY26, and EBITDA margin stayed at 51%"),
    ]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert page.tabs[0].markdown[1].value == summary


def test_summary_when_revenue_falls(monkeypatch):  # no company's did in its newest year, so halve BHP's
    real_get = mining_data.get
    monkeypatch.setattr(mining_data, "get", lambda ticker, metric, year: real_get(ticker, metric, year) / (2 if (metric, year) == ("revenue", 2026) else 1))
    page = AppTest.from_file("app.py", default_timeout=30).run()
    page.tabs[0].selectbox[0].select("BHP").run()
    assert page.tabs[0].markdown[1].value.startswith("Revenue fell 43% in FY26")


def test_margin_row():
    page = open_page()
    for ticker, margins in [("BHP", ["52%", "51%", "56%"]), ("CIA", ["36%", "29%", "28%"])]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert [tile.value for tile in page.tabs[0].metric] == margins  # oldest year first


def test_every_company():
    page = open_page()
    for ticker in {row["ticker"] for row in load()}:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert not page.exception, ticker
        split, _ = page.tabs[0].get("arrow_vega_lite_chart")
        assert chart_data(split)["std_value"].sum() == pytest.approx(100), ticker  # the pieces fill the bar


def test_net_debt_line():
    page = open_page()
    for ticker, balance in [
        ("BHP", "Net debt USD 8.7bn"),
        ("NEM", "Net cash USD 2.1bn"),  # more cash than debt
        ("CIA", "Net debt not published"),
    ]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert page.tabs[0].markdown[2].value == f":gray[Balance sheet] {balance}"


def test_revenue_split():
    page = open_page()
    for ticker, year, shares in [
        ("BHP", "FY26", ["Copper 41.7%", "Iron ore 40.6%", "Steelmaking coal 6.5%", "Energy coal 3%", "Not broken out 8.2%"]),
        ("CIA", "FY26", ["Iron ore 100%"]),  # nothing left over, so no grey piece
        ("SFR", "FY26", ["Copper 70%", "Silver 15%", "Zinc 14%", "Gold 0.5%", "Not broken out 0.5%"]),  # only a published split
    ]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert f"{year}, share of revenue" in [caption.value for caption in page.tabs[0].caption]
        bar = page.tabs[0].get("arrow_vega_lite_chart")[0]
        pieces = chart_data(bar).sort_values("place")
        assert list(pieces["label"]) == shares


def test_sells():
    page = open_page()
    for ticker, sells in [
        ("BHP", "Copper, iron ore, steelmaking coal, energy coal"),
        ("LUN", "Copper, gold"),  # not the zinc and nickel mines it sold
        ("S32", "Copper, alumina, aluminium, manganese, silver, lead, nickel"),  # mostly grey split, so what it produces
    ]:
        page.tabs[0].selectbox[0].select(ticker).run()
        assert page.tabs[0].markdown[0].value == f":gray[Sells] {sells}"


@pytest.mark.parametrize("no_split", [lambda row: False, lambda row: {**row, "std_value": None}])  # no rows at all, then rows with nothing in them
def test_company_with_no_split(monkeypatch, no_split):  # every company has one today, so take 29Metals' away. The page opens on it
    def changed(**wanted):
        rows = load(**wanted)
        if wanted.get("ticker") != "29M" or "revenue_share" not in wanted["metric"]:
            return rows
        return [row for row in map(no_split, rows) if row]
    monkeypatch.setattr(mining_data, "load", changed)
    company_tab, _ = open_page().tabs
    words = [text.value for text in company_tab.markdown]
    assert "No percentage split published" in words
    assert ":gray[Sells] Copper, zinc, gold, silver" in words  # what it produces


def test_what_a_company_produces():
    page = open_page()
    page.tabs[0].selectbox[0].select("BHP").run()
    produces = page.tabs[0].dataframe[-1]
    assert sorted(produces.value["commodity"]) == [
        "copper", "energy coal", "gold", "iron ore", "steelmaking coal", "uranium",
    ]
    assert set(produces.value["fiscal_year"]) == {2026}  # newest year only


def test_card_titles():
    company_tab, industry_tab = open_page().tabs
    assert [title.value.lower() for title in company_tab.subheader] == ["business description", "what it produces", "revenue breakdown", "key financials"]
    assert [title.value for title in industry_tab.subheader] == ["Output by company", "EBITDA margin (%)"]


def test_tables_have_readable_headings():
    for tab in open_page().tabs:
        [table] = tab.dataframe
        labels = json.loads(table.proto.columns)
        for column in table.value.columns:
            assert "_" not in labels[column]["label"], column


def test_web_figures_are_up_to_date():
    build_data = runpy.run_path("web/build_data.py")
    saved = build_data["OUTPUT"].read_text(encoding="utf-8")
    day = re.search(r'BUILD_DATE = "(.+)"', saved)[1]  # the same day, or this would fail every morning
    assert saved == build_data["build"](day)  # if not, run: python web/build_data.py


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_web_calculations():
    result = subprocess.run(["node", "web/test.js"], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
