// The research data has tickers only, so names are set here
const COMPANIES = {
  ABX: "Barrick Mining", AEM: "Agnico Eagle Mines", ANTO: "Antofagasta", BHP: "BHP", CIA: "Champion Iron", EVN: "Evolution Mining",
  FCX: "Freeport-McMoRan", FMG: "Fortescue", KIO: "Kumba Iron Ore", LUN: "Lundin Mining", MIN: "Mineral Resources", NEM: "Newmont",
  NST: "Northern Star Resources", RIO: "Rio Tinto", S32: "South32", SCCO: "Southern Copper", SFR: "Sandfire Resources", VALE: "Vale",
};

// Every commodity in the research data. Most companies first
const COMMODITIES = [
  "copper", "gold", "iron ore", "silver", "molybdenum", "nickel", "zinc", "alumina", "aluminium",
  "steelmaking coal", "bauxite", "energy coal", "lead", "lithium", "manganese", "uranium",
];

// One colour per commodity, so copper is always copper-coloured
const COLOURS = {
  "copper": "#c78f58", "iron ore": "#a5523f", "steelmaking coal": "#4a7ba6", "energy coal": "#cbd5e0", "gold": "#ecd566",
  "silver": "#cbd5e0", "zinc": "#3a948b", "nickel": "#6fa3c9", "molybdenum": "#8379c4", "not broken out": "#3d3c42",
  "aluminium": "#6fa3c9", "bauxite": "#e6d9c0", "alumina": "#5a5fb0", "lithium": "#8379c4",
};
const OTHER_COLOUR = "#88868e"; // lead, manganese and uranium


// ---------- Working out the numbers ----------

// Rows where every column matches, e.g. find({ ticker: "BHP", metric: "revenue" })
function find(filters) {
  return DATA.filter((row) => Object.keys(filters).every((column) => row[column] === filters[column]));
}

// One number, or null if it wasn't published
function get(ticker, metric, year) {
  const [row] = find({ ticker, metric, year });
  return row ? row.value : null;
}

// The newest row for each ticker or commodity. Left out if the newest year has no figure, e.g. a mine that was sold
function newestBy(column, rows) {
  const newest = new Map();
  for (const row of rows) newest.set(row[column], row); // rows run oldest to newest, so the last one wins
  return [...newest.values()].filter((row) => row.value !== null);
}

const latestYear = (ticker) => Math.max(...find({ ticker, metric: "revenue" }).map((row) => row.year)); // 2025 or 2026
const currency = (ticker) => find({ ticker, metric: "revenue" })[0].unit.slice(0, 3); // "USD million" becomes "USD"
const oneDecimal = (number) => Number(number.toFixed(1)); // 41.6695 becomes 41.7, and 44.0 becomes 44
const capitalise = (text) => text[0].toUpperCase() + text.slice(1);
const fy = (year) => "FY" + (year % 100); // 2026 becomes FY26

// "Revenue rose 15% in FY26, and EBITDA margin rose from 51% to 56%"
function summary(ticker) {
  const year = latestYear(ticker);
  const growth = (get(ticker, "revenue", year) / get(ticker, "revenue", year - 1) - 1) * 100;
  const before = get(ticker, "ebitda_margin", year - 1).toFixed(0);
  const now = get(ticker, "ebitda_margin", year).toFixed(0);
  let change = `stayed at ${now}%`;
  if (Number(now) > Number(before)) change = `rose from ${before}% to ${now}%`;
  if (Number(now) < Number(before)) change = `fell from ${before}% to ${now}%`;
  return `Revenue ${growth > 0 ? "rose" : "fell"} ${Math.abs(growth).toFixed(0)}% in ${fy(year)}, and EBITDA margin ${change}`;
}

function balance(ticker) {
  const netDebt = get(ticker, "net_debt", latestYear(ticker));
  if (netDebt === null) return "Net debt not published";
  const label = netDebt < 0 ? "Net cash" : "Net debt"; // below 0 = more cash than debt
  return `${label} ${currency(ticker)} ${(Math.abs(netDebt) / 1000).toFixed(1)}bn`;
}

// Each commodity's share of revenue, biggest first, with the part that isn't broken out last
function revenueSplit(ticker) {
  let rows = find({ ticker, metric: "revenue_share_calculated" });
  if (rows.length === 0) rows = find({ ticker, metric: "revenue_share" }); // South32 and Sandfire only have the published one
  rows = rows.filter((row) => row.value !== null);
  const year = Math.max(...rows.map((row) => row.year)); // one year only, a mix wouldn't add up to 100
  const parts = rows.filter((row) => row.year === year).map((row) => ({ name: row.commodity, share: oneDecimal(row.value) }));
  parts.sort((a, b) => b.share - a.share);
  const rest = oneDecimal(100 - parts.reduce((total, part) => total + part.share, 0));
  if (rest > 0) parts.push({ name: "not broken out", share: rest });
  return { year, parts, rest };
}

// The main markets' share of revenue, then everywhere else. Empty if the company doesn't publish it
function customerSplit(ticker) {
  const rows = LOCATIONS[ticker];
  if (rows.length === 0) return [];
  const revenue = get(ticker, "revenue", rows[0].year); // not the rows added up: Lundin and Mineral Resources leave some revenue out
  const parts = ABOUT[ticker].markets.split(", ").map((name) => ({ name, share: oneDecimal((rows.find((row) => row.name === name).value / revenue) * 100) }));
  const rest = oneDecimal(100 - parts.reduce((sum, part) => sum + part.share, 0));
  if (rest > 0) parts.push({ name: "Other", share: rest });
  return parts;
}

const produces = (ticker) => newestBy("commodity", find({ ticker, metric: "production" }));

function sells(ticker) {
  const { parts, rest } = revenueSplit(ticker);
  let names = parts.map((part) => part.name).filter((name) => name !== "not broken out");
  if (rest > 50) names = produces(ticker).map((row) => row.commodity); // South32: the split misses most of what it sells
  return capitalise(names.join(", "));
}

const output = (commodity) => newestBy("ticker", find({ commodity, metric: "production" })).sort((a, b) => b.value - a.value);
const ranking = () => newestBy("ticker", find({ metric: "ebitda_margin" })).sort((a, b) => b.value - a.value);


// ---------- Putting them on the page ----------

const withCommas = (number) => number.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function fill(id, html) {
  document.getElementById(id).innerHTML = html;
}

function showCompany(ticker) {
  const year = latestYear(ticker);
  const money = currency(ticker);
  fill("company-name", COMPANIES[ticker]);
  fill("headline", `${fy(year)} revenue ${money} ${(get(ticker, "revenue", year) / 1000).toFixed(1)}bn`);
  fill("sells", sells(ticker));

  const text = (field) => ABOUT[ticker][field] || "Not published";
  fill("customers", text("customers"));
  fill("revenue-model", text("revenue_model"));
  fill("headquarters", text("headquarters"));
  fill("markets", text("markets"));
  fill("leadership", text("leadership"));

  const split = revenueSplit(ticker);
  fill("split-year", `${fy(split.year)}, share of revenue`);
  fill("stripe", split.parts.map((part) => `<div style="flex: ${part.share} 0 0; background: ${COLOURS[part.name]}"></div>`).join(""));
  fill("shares", split.parts.map((part) => `<li><i style="background: ${COLOURS[part.name]}"></i>${capitalise(part.name)}<b>${part.share}%</b></li>`).join(""));

  const customers = customerSplit(ticker);
  const published = customers.length > 0;
  const widest = Math.max(...customers.map((part) => part.share));
  fill("locations-title", "By customer location" + (published ? `, ${fy(LOCATIONS[ticker][0].year)}` : "*"));
  fill("locations", customers.map((part) => `<li>${part.name}<span><i style="width: ${(part.share / widest) * 100}%"></i></span><b>${part.share}%</b></li>`).join(""));
  fill("locations-note", published ? "" : "* This company doesn't publish its revenue by customer location");

  fill("produces", produces(ticker).map((row) => `<tr><td>${capitalise(row.commodity)}</td><td class="number">${withCommas(row.value)}</td><td>${row.unit}</td><td class="number">${row.year}</td></tr>`).join(""));

  const years = [year - 2, year - 1, year];
  const tallest = Math.max(...years.map((y) => get(ticker, "revenue", y)));
  const bar = (metric, y) => {
    const value = get(ticker, metric, y);
    return `<div class="${metric}" style="height: ${(value / tallest) * 82}%"><span>${(value / 1000).toFixed(1)}</span></div>`; // 82% leaves room for the number on top
  };
  fill("currency", `${money} billion`);
  fill("summary", summary(ticker));
  fill("bars", years.map((y) => `<div><div class="pair">${bar("revenue", y)}${bar("ebitda", y)}</div><p>${fy(y)}</p></div>`).join(""));
  fill("margins", years.map((y) => `<div>${get(ticker, "ebitda_margin", y).toFixed(0)}%</div>`).join(""));
  fill("balance", balance(ticker));
}

function showCommodity(commodity) {
  const rows = output(commodity);
  const colour = COLOURS[commodity] || OTHER_COLOUR;
  fill("commodity-name", capitalise(commodity));
  fill("commodity-headline", `${rows.length} of ${Object.keys(COMPANIES).length} companies report output`);
  fill("output-unit", `${rows[0].unit}, newest year`);
  fill("output", rows.map((row) => `<li><span>${COMPANIES[row.ticker]} <small>${fy(row.year)}</small></span>${withCommas(row.value)}<div style="width: ${(row.value / rows[0].value) * 100}%; background: ${colour}"></div></li>`).join(""));
}

function showRanking() {
  fill("ranking", ranking().map((row) => `<tr><td>${COMPANIES[row.ticker]}<small>${row.warning}</small></td><td class="number">${row.year}</td><td class="number">${row.value.toFixed(1)}%</td></tr>`).join(""));
}

function showPage(name) {
  for (const page of ["company", "industry"]) {
    document.getElementById(`${page}-page`).hidden = page !== name;
    document.getElementById(`show-${page}`).setAttribute("aria-pressed", page === name);
  }
}

function start() {
  const company = document.getElementById("company");
  const commodity = document.getElementById("commodity");
  fill("company", Object.keys(COMPANIES).map((ticker) => `<option value="${ticker}">${COMPANIES[ticker]}</option>`).join(""));
  fill("commodity", COMMODITIES.map((name) => `<option value="${name}">${capitalise(name)}</option>`).join(""));
  company.addEventListener("change", () => showCompany(company.value));
  commodity.addEventListener("change", () => showCommodity(commodity.value));
  document.getElementById("show-company").addEventListener("click", () => showPage("company"));
  document.getElementById("show-industry").addEventListener("click", () => showPage("industry"));
  showCompany(company.value); // .value, because a browser can remember the last pick after a refresh
  showCommodity(commodity.value);
  showRanking();
}

if (typeof document !== "undefined") start(); // test.js loads this file without a page
