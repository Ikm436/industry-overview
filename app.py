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

st.set_page_config(page_title="Mining industry overview", layout="wide")
st.title("Mining industry overview")

table = pd.DataFrame(load(metric="ebitda_margin"))  # the ratio (%), not "ebitda", which is the dollar amount

table = table.drop_duplicates("ticker", keep="last")  # last = newest year; the default keeps the oldest

view = st.segmented_control("View", ["Company", "Industry"], default="Company")  # default = the page shown first

if view == "Company":
    ticker = st.selectbox("Company", COMPANIES)  # shows the 18 tickers, saves the one picked
    st.header(COMPANIES[ticker][0])  # 0 = first part, the name
    st.caption(COMPANIES[ticker][1])  # 1 = second part, the main commodity

else:
    st.dataframe(table)  # indented under else, so it only shows on the Industry page
