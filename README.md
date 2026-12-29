# industry-overview

A dashboard that gives insights into the mining industry: how the sector works, who the key players and leaders are, and what moves them. The data covers 18 listed miners over five financial years.

This repository is the front end: the pages, dropdowns and charts, built in Python with Streamlit. The figures and ratios come from my [mining-research](https://github.com/Ikm436/mining-research) repository, where every number links to a company filing.

Mining is the first industry.

## Status

- Industry tab: in progress. Pick a commodity to see each company's latest yearly output. Also ranks the companies by latest EBITDA margin.
- Company tab: in progress. Pick a company to see a one-line summary of its latest year, three years of revenue, EBITDA and EBITDA margin in the currency it reports in, its net debt, its revenue split by commodity where published, and what it produces.

## Run it

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/streamlit run app.py
```

Run the tests with `.venv/bin/python -m pytest`.

## Update the figures

After pushing changes to mining-research:

```bash
.venv/bin/pip install --force-reinstall --no-deps git+https://github.com/Ikm436/mining-research.git
```
