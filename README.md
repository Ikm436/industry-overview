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

`web/` has the same two pages in plain HTML, CSS and JavaScript. Its Industry page starts with how many miners would be in trouble if prices fell, with a slider to change the fall, and the miners that need a closer look. It follows your computer's light or dark setting. The two pages also have a business description, revenue by customer location, a map of each company's main mines, circles comparing the size of each metal's world market, ten years of each metal's price compared with its normal level, how often each metal's price has slumped during a 3 or 5 year loan, five years of each company's debt, how close six of them are to their lenders' limits, how far prices could fall before they only cover each miner's costs, 10,000 simulated price futures for an example client with a range showing how much the answer depends on how they are run, how loans made at high prices turned out, whether each miner's cash flow covers its mine spending, how much debt is safe at a bad price, and when each company's debt falls due. Picking a metal makes every chart and heading about that metal or its miners. On a phone, four of the charts start closed, with only their heading showing. Open `web/index.html` in a browser; there is nothing to install or run.

| File | What it does |
|---|---|
| index.html | The structure of the page |
| style.css | The look of the Company page |
| industry.css | The look of the Industry page, in light and dark |
| app.js | Works out the numbers and fills in the page |
| data.js | The figures, made by `build_data.py` |
| prices.js | Monthly metal prices, made by `build_prices.py`: the last ten years, and the full history since 1990 |
| price_levels.csv | Each metal's mid-cycle price and bad price, and where they come from |
| d3-hierarchy.min.js | Fits circles together without overlapping, from [D3](https://d3js.org) (ISC licence) |
| world.js | Country outlines for the mine map, simplified from [Natural Earth](https://www.naturalearthdata.com/) (public domain) |

Test its calculations with `node web/test.js`.

### Who needs a closer look

Each miner gets four tests. The cut-offs are mine, not a bank policy, and are together at the top of `app.js`.

| Test | Red | Amber |
|---|---|---|
| Debt (net debt / EBITDA) | over 3x | over 1.5x, or over 3x in any of the five years |
| Room before the lenders' limit | under 25% | under 50% |
| Cover for the next year's debt | under 1.5x | under 2.5x |
| Price fall that takes debt to 3x | under 10%, or already over 3x | under 20% |

Any red, or two ambers, means a closer look. One amber means watch. A test is grey when there is nothing to compare, such as no published limit, and grey is never counted as clear. Having no debt due within a year is clear, and so is net cash.

### What a price fall does

- New EBITDA = EBITDA - price fall x revenue, from each miner's newest year.
- A miner is in trouble if it has net debt, and its new EBITDA is zero or less or its debt is over 3x the new EBITDA. It gets a red ring on every chart, and its ticker always shows on the circles. A miner with no circle is named underneath.
- The price fall that takes a miner to 3x = (EBITDA - net debt / 3) / revenue. Miners with net cash are left out.

This is my estimate. Sales volumes and costs stay the same and every product falls together. The fall is from each miner's last reported year, not today's price. Hedges aren't counted.

### How loans made at high prices turned out

Each line is a metal's monthly price divided by its average over the last 120 months, including that month. Every month with 120 months behind it and 60 after it is one 5-year loan. At 1.5x or more the price was high (`HIGH` in `app.js`), and under 1x it was low. Whether a loan met a deep slump is counted [the same way as in the deep slumps chart](#how-the-deep-slumps-are-counted), for 5-year loans. Loans overlap, so this is a few real slumps.

### How mine spending cover works

Cover = (operating cash flow - price fall x revenue) / capital expenditure, from each miner's newest year. Under 1x, it can't pay for its mine spending. The price fall is the same slider as the circles. The chart stops at 4x and -2x, and marks anything further with an arrow. Miners in trouble at that fall have a red ring and their ticker beside it.

First Quantum's newest cash flow includes US$1bn paid up front for future gold. Its dot uses the reported figure, and a line under the chart gives its cover without that money. `build_data.py` finds the amount in the notes of `mining_data`.

This is my estimate. Tax would also fall, and miners can delay spending, so the real gap is smaller. Companies also differ on what they count, such as interest paid and exploration.

### How much debt is safe

- Price fall = 1 - bad price / average of the newest 12 months. The bad prices are my own stress test, not a forecast.
- Most debt / EBITDA = 3 x (1 - price fall / EBITDA margin), and never below zero.

A client on its metal's line would reach 3x at the bad price. The dot is the example client from the futures sliders, not a real company.

### How the futures work

An example client, set by two sliders, is tested against 10,000 simulated five-year price paths for each metal. It is not a real company, and this is not a forecast.

1. Take each month's price change since 1990 (December 2008 for iron ore), as a log change, and subtract the metal's average, so there is no trend.
2. Each future joins five random blocks of 12 months in a row, starting from the newest price.
3. Each month, average the last 12 months. The first averages still include real past months.
4. The client starts from the average of the newest 12 real months. It goes over 3x when the average falls by more than margin x (1 - debt / 3). At a 50% margin and debt of 1.5x EBITDA, that is 25%.

Costs and sales stay the same, and hedges aren't counted. The random numbers start from a fixed seed (`SEED` in `app.js`), so the results only change when the prices do. The chart draws 200 futures, but the hill and the percentage count all 10,000.

Each metal then runs five more times, changing one thing each time (`WAYS` in `app.js`): 1-month blocks, 24-month blocks, keeping the past trend, only the older half of the price changes, and only the newer half. Each half has its own average taken out. The range is the lowest and highest percentage of all six runs. It shows how much the answer depends on my choices, not everything that could happen.

For a client with a 50% margin and debt of 1.5x EBITDA, using prices up to November 2026:

| Metal | Futures over 3x | Range |
|---|---|---|
| Gold | 44% | 17% to 46% |
| Copper | 45% | 30% to 51% |
| Iron ore | 58% | 55% to 60% |
| Aluminium | 39% | 31% to 42% |
| Nickel | 57% | 45% to 59% |
| Zinc | 40% | 30% to 40% |
| Silver | 88% | 80% to 90% |

Most of the changes make the risk look smaller, so the main run is on the cautious side. Gold moves the most, because keeping its past rise makes a deep fall much less likely.

### How the debt charts work

- **Five years of debt:** net debt divided by EBITDA for each company. A gap is a year when EBITDA was zero or negative. The 3x line is the red cut-off above.
- **Room before the limit:** how far EBITDA could fall before a company reaches the limit its lenders set, which is 1 - ratio / limit. It covers the six companies that publish a limit on debt compared with EBITDA. It uses the lowest limit that applies now or later, and leaves out limits that have ended, been replaced or been waived. "Now" is the day `build_data.py` last ran, so run it again to bring the limits up to date.

The room is my estimate. Lenders use their own definitions, so their ratios can differ.

### How costs are compared with prices

Room is 1 - cost / price: how far the price could fall before it only covers the cost. A cost and a price are paired only when the company, metal, year and unit all match, so Australian, Canadian and US dollars are never mixed.

Companies measure costs in different ways, so only compare rows with the same cost type. Hollow dots are costs that leave something out, so the real room is smaller. A mine counts as sold when the notes give a sale date after that year-end, and is listed under the chart instead of in it. The heading only looks at each company's main metal, and names the one whose room fell most. That miner is the first row, and the rest run from the least room. The heading on whether room grew or shrank only counts miners with a figure for 2025 or later.

### How debt falling due is worked out

Cover is (cash + undrawn bank loans) / debt due within a year, from each company's newest year. The second chart splits all of a company's debt into within 1 year, 1 to 5 years and after 5 years.

- If undrawn loans aren't published, or are in a different currency from the cash, only cash is counted and the row says "cash only". Currencies are never converted, and a blank is never treated as zero.
- Some companies include future interest in these figures and others only the loan amount, so the two types aren't exactly comparable. Each row says which it is. Leases are left out.
- "Refinanced since" means the newest refinancing information is dated after that year-end. The bars don't include it.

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

This downloads the monthly prices from the World Bank's [Commodity Price Data (The Pink Sheet)](https://www.worldbank.org/en/research/commodity-markets), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), for 7 metals. The price strips use the last 120 months, divided by each metal's mid-cycle price. The deep slumps use every month since January 1990, or since December 2008 for iron ore, because earlier prices were yearly contracts.

The mid-cycle and bad prices don't refresh by themselves. Mid-cycle prices are from Fitch, December 2026, except silver's, which is its ten-year average. Bad prices are my own stress test, not a forecast. To change them, edit `web/price_levels.csv` and run the command again.

### How the deep slumps are counted

1. A loan starts in every month that has 12 months of prices before it and the full 3 or 5 years after it.
2. Its start is the average price over the 12 months up to that month.
3. If any separate year of the loan averages at least 25% below the start, it hit a deep slump.

These are real past prices, not a simulation. Loans that start close together overlap, so the percentages come from a few real slumps and aren't the chance of one. The charts draw every fourth loan, but the percentages count them all.
