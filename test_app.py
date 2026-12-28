"""Run: .venv/bin/python -m pytest"""
import pytest
from streamlit.testing.v1 import AppTest


def open_page(view=None):
    page = AppTest.from_file("app.py", default_timeout=30).run()
    if view and page.button_group:
        page.button_group[0].set_value([view]).run()
    assert not page.exception, page.exception[0].message
    return page


def table_on(page):
    assert page.dataframe, "there is no table on this page yet"
    return page.dataframe[0].value


def test_table_of_margins():
    table = table_on(open_page("Industry"))
    fortescue = table[(table["ticker"] == "FMG") & (table["fiscal_year"] == 2026)]
    assert fortescue["std_value"].iloc[0] == pytest.approx(50.9, abs=0.05)


def test_newest_year_only():
    table = table_on(open_page("Industry"))
    assert len(table) == 18 and table["ticker"].is_unique
    assert table.set_index("ticker")["fiscal_year"]["BHP"] == 2026


def test_two_pages():
    page = open_page("Company")
    assert page.button_group, "there is no switch on the page yet"
    assert not page.dataframe, "the comparison table should only be on the Industry page"
    assert open_page("Industry").dataframe


def test_pick_a_company():
    page = open_page("Company")
    page.button_group[0].set_value(["Company"])  # Streamlit's tester forgets the switch is a list after one run
    page.selectbox[0].select("FMG").run()
    assert not page.exception, page.exception[0].message
    assert page.header[0].value == "Fortescue"
