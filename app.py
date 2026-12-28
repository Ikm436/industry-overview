import pandas as pd
import streamlit as st
from mining_data import load

# The research data has tickers only, so names and peer groups are set here
COMPANIES = {
    "ABX": ("Barrick Mining", "Gold"),
    "AEM": ("Agnico Eagle Mines", "Gold"),
    "ANTO": ("Antofagasta", "Copper"),
    "BHP": ("BHP", "Diversified"),
    "CIA": ("Champion Iron", "Iron ore"),
    "EVN": ("Evolution Mining", "Gold"),
    "FCX": ("Freeport-McMoRan", "Copper"),
    "FMG": ("Fortescue", "Iron ore"),
    "KIO": ("Kumba Iron Ore", "Iron ore"),
    "LUN": ("Lundin Mining", "Copper"),
    "MIN": ("Mineral Resources", "Iron ore"),
    "NEM": ("Newmont", "Gold"),
    "NST": ("Northern Star Resources", "Gold"),
    "RIO": ("Rio Tinto", "Diversified"),
    "S32": ("South32", "Diversified"),
    "SCCO": ("Southern Copper", "Copper"),
    "SFR": ("Sandfire Resources", "Copper"),
    "VALE": ("Vale", "Iron ore"),
}

# Every commodity in the research data, spelled the same way. Most companies first
COMMODITIES = [
    "copper", "gold", "iron ore", "silver", "molybdenum", "nickel", "zinc", "alumina", "aluminium",
    "steelmaking coal", "bauxite", "energy coal", "lead", "lithium", "manganese", "uranium",
]

st.set_page_config(page_title="Mining industry overview", layout="wide")
st.title("Mining industry overview")

table = pd.DataFrame(load(metric="ebitda_margin"))  # the ratio (%), not "ebitda", which is the dollar amount

table = table.drop_duplicates("ticker", keep="last")  # last = newest year; the default keeps the oldest

company_tab, industry_tab = st.tabs(["Company", "Industry"])  # one variable per tab

with company_tab:
    ticker = st.selectbox("Company", COMPANIES)  # shows the 18 tickers, saves the one picked
    st.header(COMPANIES[ticker][0])  # 0 = first part, the name 
    st.caption(COMPANIES[ticker][1])  # 1 = second part, the main commodity
    financials = pd.DataFrame(load(ticker = ticker, metric=["revenue", "ebitda"]))  # one company, all 5 years
    money = financials["std_unit"].iloc[0]  # currency differs by company, e.g. Kumba reports in rand
    st.subheader("Revenue and Ebitda")
    st.bar_chart(financials, x="fiscal_year", y="std_value", color = "metric", stack =False, x_label="Financial year", y_label=money)  # side by side, because EBITDA is already part of revenue

with industry_tab:
    commodity = st.selectbox("Commodity", COMMODITIES)  # saves the one picked, used on the next line
    output = pd.DataFrame(load(metric="production", asset="group", commodity=commodity))  # "group" = whole company, not one mine
    output = output.drop_duplicates("ticker", keep="last")  # newest year only, or 5 years would stack into one bar
    output = output.dropna(subset=["std_value"])  # no figure is not zero, so leave the company out
    unit = output["std_unit"].iloc[0]  # column first, then row; 0 = first row, as all rows share one unit
    st.bar_chart(output, x="ticker", y="std_value", x_label="Company", y_label=unit)  # no quotes, so it shows kt, Mt or koz, not the word "unit"
    st.subheader("EBITDA margin (%)")
    ranking = table.sort_values("std_value", ascending=False)  # False = biggest first, so the best margin is at the top
    st.dataframe(ranking[["ticker", "fiscal_year", "std_value", "ratio_warning"]], hide_index=True)  # the warning says when a margin is not a fair comparison
