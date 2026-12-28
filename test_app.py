"""Run: .venv/bin/python -m pytest"""
import pyarrow as pa
import pytest
from mining_data import load
from streamlit.testing.v1 import AppTest


def open_page():
    page = AppTest.from_file("app.py", default_timeout=30).run()
    assert not page.exception, page.exception[0].message
    return page


def test_table_of_margins():
    _, industry = open_page().tabs
    table = industry.dataframe[0].value
    fortescue = table[(table["ticker"] == "FMG") & (table["fiscal_year"] == 2026)]
    assert fortescue["std_value"].iloc[0] == pytest.approx(50.9, abs=0.05)


def test_newest_year_only():
    _, industry = open_page().tabs
    table = industry.dataframe[0].value
    assert len(table) == 18 and table["ticker"].is_unique
    assert table.set_index("ticker")["fiscal_year"]["BHP"] == 2026


def test_table_is_only_on_the_industry_tab():
    company, industry = open_page().tabs
    assert (company.label, industry.label) == ("Company", "Industry")
    assert not company.dataframe


def test_pick_a_company():
    page = open_page()
    page.tabs[0].selectbox[0].select("FMG").run()
    assert not page.exception, page.exception[0].message
    assert page.header[0].value == "Fortescue"


def test_dropdown_has_every_commodity_in_the_data():
    _, industry = open_page().tabs
    in_data = {row["commodity"] for row in load()} - {"group"}  # "group" means the whole company
    assert set(industry.selectbox[0].options) == in_data


def test_chart_of_revenue_and_ebitda():
    page = open_page()
    page.tabs[0].selectbox[0].select("BHP").run()
    [chart] = page.tabs[0].get("arrow_vega_lite_chart")
    bars = pa.ipc.open_stream(chart.proto.datasets[0].data.data).read_pandas()
    assert len(bars) == 10  # 5 years x 2 measures
    assert {58760, 32947} <= set(bars["std_value"])  # BHP's 2026 revenue and EBITDA
