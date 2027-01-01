# industry-overview

A dashboard that gives insights into the mining industry: how the sector works, who the key players and leaders are, and what moves them. The data covers 25 listed miners over five financial years.

This repository is the front end: the pages, dropdowns and charts, built in Python with Streamlit. The figures and ratios come from my [mining-research](https://github.com/Ikm436/mining-research) repository, where every company figure links to its filing. World output comes from the US Geological Survey, and metal prices from the World Bank.

Mining is the first industry.

## Status

- Industry tab: in progress. Pick a commodity to see each company's latest yearly output. Also ranks the companies by latest EBITDA margin.
- Company tab: in progress. Pick a company to see what it sells, a one-line summary of its latest year, three years of revenue, EBITDA and EBITDA margin in the currency it reports in, its net debt, its revenue split by commodity, and what it produces.

## Run it

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/streamlit run app.py
```

Run the tests with `.venv/bin/python -m pytest`.

## Web version

`web/` has the same two pages in plain HTML, CSS and JavaScript, plus a business description, revenue by customer location, a map of each company's main mines, circles comparing the size of each metal's world market, and ten years of each metal's price compared with its normal level. Open `web/index.html` in a browser; there is nothing to install or run.

| File | What it does |
|---|---|
| index.html | The structure of the page |
| style.css | The look |
| app.js | Works out the numbers and fills in the page |
| data.js | The figures, made by `build_data.py` |
| prices.js | Ten years of monthly metal prices, made by `build_prices.py` |
| price_levels.csv | Each metal's mid-cycle price and bad price, and where they come from |
| d3-hierarchy.min.js | Fits circles together without overlapping, from [D3](https://d3js.org) (ISC licence) |
| world.js | Country outlines for the mine map, simplified from [Natural Earth](https://www.naturalearthdata.com/) (public domain) |

Test its calculations with `node web/test.js`.

## Update the figures

After pushing changes to mining-research:

```bash
.venv/bin/pip install --force-reinstall --no-deps git+https://github.com/Ikm436/mining-research.git
.venv/bin/python web/build_data.py
```

### Refresh the prices

The World Bank publishes new prices early each month. To get them:

```bash
.venv/bin/python web/build_prices.py
```

This downloads the monthly prices from the World Bank's [Commodity Price Data (The Pink Sheet)](https://www.worldbank.org/en/research/commodity-markets), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and keeps the last 120 months of 7 metals. The page divides each price by the metal's mid-cycle price.

The mid-cycle and bad prices don't refresh by themselves. Mid-cycle prices are from Fitch, December 2026, except silver's, which is its ten-year average. Bad prices are my own stress test, not a forecast. To change them, edit `web/price_levels.csv` and run the command again.
