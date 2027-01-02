import altair as alt
import pandas as pd
import streamlit as st
from mining_data import get, load


# The research data has tickers only, so names and peer groups are set here
COMPANIES = {
    "29M": ("29Metals", "Copper"),
    "ABX": ("Barrick Mining", "Gold"),
    "AEM": ("Agnico Eagle Mines", "Gold"),
    "AIS": ("Aeris Resources", "Copper"),
    "ANTO": ("Antofagasta", "Copper"),
    "BHP": ("BHP", "Diversified"),
    "CIA": ("Champion Iron", "Iron ore"),
    "EVN": ("Evolution Mining", "Gold"),
    "FCX": ("Freeport-McMoRan", "Copper"),
    "FM": ("First Quantum Minerals", "Copper"),
    "FMG": ("Fortescue", "Iron ore"),
    "GMD": ("Genesis Minerals", "Gold"),
    "KIO": ("Kumba Iron Ore", "Iron ore"),
    "LUN": ("Lundin Mining", "Copper"),
    "MIN": ("Mineral Resources", "Iron ore"),
    "MMI": ("Metro Mining", "Bauxite"),
    "NEM": ("Newmont", "Gold"),
    "NIC": ("Nickel Industries", "Nickel"),
    "NST": ("Northern Star Resources", "Gold"),
    "RIO": ("Rio Tinto", "Diversified"),
    "RMS": ("Ramelius Resources", "Gold"),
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

# One colour per commodity, so copper is always copper-coloured
COLOURS = {
    "copper": "#c78f58", "iron ore": "#a5523f", "steelmaking coal": "#4a7ba6", "energy coal": "#cbd5e0", "gold": "#ecd566",
    "silver": "#cbd5e0", "zinc": "#b072a4", "nickel": "#4da382", "molybdenum": "#8379c4", "not broken out": "#3d3c42",
    "aluminium": "#6fa3c9", "bauxite": "#e6d9c0", "alumina": "#5a5fb0", "lithium": "#8379c4",
}

st.set_page_config(page_title="Mining industry overview", layout="wide")
st.html("style.css")  # loads the look of the page: the switch and the big name

table = pd.DataFrame(load(metric="ebitda_margin"))  # the ratio (%), not "ebitda", which is the dollar amount

table = table.drop_duplicates("ticker", keep="last")  # last = newest year; the default keeps the oldest

company_tab, industry_tab = st.tabs(["Company", "Industry"])  # one variable per tab

with company_tab:
    ticker = st.selectbox("Company", COMPANIES, format_func=lambda t: COMPANIES[t][0], label_visibility="collapsed")  # shows the name, still saves the ticker
    financials = pd.DataFrame(load(ticker = ticker, metric=["revenue", "ebitda"]))  # one company, all 5 years
    money = financials["std_unit"].iloc[0]  # currency differs by company, e.g. Kumba reports in rand
    latest = financials["fiscal_year"].max()  # newest year differs by company, 2025 or 2026
    revenue = get(ticker, "revenue", latest)  # get = one number, load = a whole table
    margin = get(ticker, "ebitda_margin", latest)
    st.caption(f"FY{latest % 100} revenue {money[:3]} {revenue / 1000:.1f}bn")  # % 100 = last two digits, / 1000 = millions to billions
    left,right = st.columns(2)  # two cards side by side, the side decides where a box goes
    business = left.container(border=True)  # boxes show in the order they're made here, not the order they're filled below
    output_box = left.container(border=True)
    breakdown = right.container(border=True)
    key_numbers = right.container(border=True)
    with key_numbers:
        st.subheader("Key financials")
        st.caption(f"{money[:3]} billion")
        old_revenue = get(ticker, "revenue", latest - 1)  # the year before, to compare with
        old_margin = get(ticker, "ebitda_margin", latest - 1)
        growth = ((revenue / old_revenue)-1) * 100  # - 1 leaves only the extra part: 115% of last year = 15% growth
        direction = "rose" if growth > 0 else "fell"  # a whole if on one line
        if round(margin) == round(old_margin):  # e.g. Fortescue, 51.1 to 50.9, would read "fell from 51% to 51%"
            change = f"stayed at {margin:.0f}%"
        elif margin > old_margin:
            change = f"rose from {old_margin:.0f}% to {margin:.0f}%"
        else:
            change = f"fell from {old_margin:.0f}% to {margin:.0f}%"
        st.write(f"Revenue {direction} {abs(growth):.0f}% in FY{latest % 100}, and EBITDA margin {change}")  # abs drops the minus sign, "fell" already says it
        recent = financials[financials["fiscal_year"] > latest - 3].copy()  # newest 3 years only; copy so financials stays as it was
        recent["billions"] = recent["std_value"] / 1000  # millions to billions
        recent["name"] = recent["metric"].map({"revenue": "Revenue", "ebitda": "EBITDA"})  # names people see in the legend
        recent["year"] = "FY" + (recent["fiscal_year"] % 100).astype(str)  # 2026 becomes FY26
        order = ["Revenue", "EBITDA"]  # revenue first, in the bars and the legend
        bars = alt.Chart(recent).mark_bar(cornerRadiusEnd=3).encode(
            x=alt.X("year", title=None, axis=alt.Axis(labelAngle=0)),
            xOffset=alt.XOffset("name", sort=order),  # side by side, because EBITDA is already part of revenue
            y=alt.Y("billions", axis=None),  # no axis, the numbers sit above the bars
            color=alt.Color("name", title=None, scale=alt.Scale(domain=order, range=["#4c4a51", "#c78f58"]), legend=alt.Legend(orient="top")),
        )
        numbers = bars.mark_text(dy=-10, fontSize=14).encode(text=alt.Text("billions", format=".1f"), color=alt.value("#eaeaea"))
        st.altair_chart(bars + numbers)  # + lays the numbers over the bars
        st.caption("EBITDA margin (EBITDA as a share of revenue)")
        for column, year in zip(st.columns(3), [latest - 2, latest - 1, latest]):  # zip pairs each column with its year, oldest first
            year_margin = get(ticker, "ebitda_margin", year)  # year changes each time round, latest would not
            column.metric(f"FY{year % 100}", f"{year_margin:.0f}%", label_visibility="collapsed")  # label hidden, the chart above already shows the year
        net_debt = get(ticker, "net_debt", latest)
        if net_debt is None:  # check this first, None can't be compared with 0
            balance = "Net debt not published"
        elif net_debt < 0:  # below 0 = more cash than debt, so the label and the sign both flip
            balance = f"Net cash {money[:3]} {-net_debt / 1000:.1f}bn"
        else:
            balance = f"Net debt {money[:3]} {net_debt / 1000:.1f}bn"
        st.write(f":gray[Balance sheet] {balance}")  # :gray[...] makes those words grey

    with breakdown:
        st.subheader("Revenue breakdown")
        split = pd.DataFrame(load(ticker=ticker, metric=["revenue_share", "revenue_share_calculated"]), columns=["commodity", "fiscal_year", "metric", "std_value"])  # % of revenue from each commodity
        split = split.dropna(subset=["std_value"])  # some companies stopped publishing it, so newer years can be empty
        if "revenue_share_calculated" in list(split["metric"]):  # worked out from sales; only South32 and Sandfire need the published one
            split = split[split["metric"] == "revenue_share_calculated"]
        if split.empty:
            st.write("No percentage split published")
            rest = 100  # so "Sells" below lists what it produces instead
        else:
            split_year = split["fiscal_year"].max()  # the newest year with a split
            split = split[split["fiscal_year"] == split_year]  # one year only, a mix of years wouldn't add up to 100
            st.caption(f"FY{split_year % 100}, share of revenue")
            split = split[["commodity", "std_value"]].sort_values("std_value", ascending=False)  # biggest first
            split["std_value"] = split["std_value"].round(1)  # calculated shares are long, like 41.6695
            rest = round(100 - split["std_value"].sum(), 1)
            if rest > 0:  # so the split never looks more complete than it is
                split.loc["rest"] = ["not broken out", rest]  # adds a row at the bottom
            split["label"] = split["commodity"].str.capitalize() + " " + split["std_value"].map("{:g}%".format)  # :g drops spare zeros, 44.0 becomes 44
            split["place"] = range(len(split))  # 0, 1, 2... keeps this order in the bar, so the grey piece stays last
            colours = alt.Scale(domain=list(split["label"]), range=[COLOURS[name] for name in split["commodity"]])  # pairs each label with its colour
            stripe = alt.Chart(split, height=65 + 22 * len(split)).mark_bar(size=18, stroke="#18181a", strokeWidth=2).encode(  # taller with more labels; the outline matches the page, so it looks like a gap
                x=alt.X("std_value", axis=None, scale=alt.Scale(domain=[0, 100])),  # a full bar is always 100%
                order="place",
                color=alt.Color("label", title=None, scale=colours, legend=alt.Legend(orient="bottom", direction="vertical", labelFontSize=14)),
            )
            st.altair_chart(stripe)

    with output_box:
        st.subheader("What it produces")
        produces = pd.DataFrame(load(ticker=ticker, metric="production", asset="group"))
        produces = produces.drop_duplicates("commodity", keep="last")  # one row for each commodity, its newest year
        produces = produces.dropna(subset=["std_value"])  # e.g. South32 sold its steelmaking coal mines
        st.dataframe(produces[["commodity", "std_value", "std_unit", "fiscal_year"]], hide_index=True, column_config={
            "commodity": "Commodity",
            "std_value": st.column_config.NumberColumn("Output", format="%.1f"),
            "std_unit": "Unit",
            "fiscal_year": "Year",
        })  # left = name in the data, right = name people see

    with business:  # filled last, because it needs split and produces from above
        st.subheader("Business description")
        if rest > 50:  # mostly grey, e.g. South32, so the split misses most of what it sells
            sells = list(produces["commodity"])
        else:
            sells = list(split["commodity"])  # biggest first
        if "not broken out" in sells:
            sells.remove("not broken out")
        st.write(f":gray[Sells] {', '.join(sells).capitalize()}")  # join puts a comma between each



with industry_tab:
    commodity = st.selectbox("Commodity", COMMODITIES, format_func=str.capitalize, label_visibility="collapsed")  # shows Copper, still saves copper
    output = pd.DataFrame(load(metric="production", asset="group", commodity=commodity))  # "group" = whole company, not one mine
    output = output.drop_duplicates("ticker", keep="last")  # newest year only, or 5 years would stack into one bar
    output = output.dropna(subset=["std_value"])  # no figure is not zero, so leave the company out
    unit = output["std_unit"].iloc[0]  # column first, then row; 0 = first row, as all rows share one unit

    left, right = st.columns(2)

    with left.container(border=True):
        st.subheader("Output by company")
        st.bar_chart(output, x="ticker", y="std_value", x_label="Company", y_label=unit)  # no quotes, so it shows kt, Mt or koz, not the word "unit"

    with right.container(border=True):
        st.subheader("EBITDA margin (%)")
        ranking = table.sort_values("std_value", ascending=False)  # False = biggest first, so the best margin is at the top
        st.dataframe(ranking[["ticker", "fiscal_year", "std_value", "ratio_warning"]], hide_index=True, column_config={
            "ticker": "Company",
            "fiscal_year": "Year",
            "std_value": st.column_config.NumberColumn("Margin", format="%.1f%%"),
            "ratio_warning": "Warning",
        })  # the warning says when a margin is not a fair comparison


