// My cut-offs, not a bank policy. Change them here and the page follows
const CUT_OFFS = {
  debt: { red: 3, amber: 1.5 }, // net debt / EBITDA, over this. Amber too if it went over the red one in any year
  room: { red: 25, amber: 50 }, // % EBITDA could fall before the lenders' limit, under this
  cover: { red: 1.5, amber: 2.5 }, // times cash and undrawn loans cover the next year's debt, under this
  fall: { red: 10, amber: 20 }, // % prices could fall before debt reaches the red line above, under this
};

// The research data has tickers only, so names are set here
const COMPANIES = {
  "29M": "29Metals", ABX: "Barrick Mining", AEM: "Agnico Eagle Mines", AIS: "Aeris Resources", ANTO: "Antofagasta", BHP: "BHP", CIA: "Champion Iron",
  EVN: "Evolution Mining", FCX: "Freeport-McMoRan", FM: "First Quantum Minerals", FMG: "Fortescue", GMD: "Genesis Minerals", KIO: "Kumba Iron Ore",
  LUN: "Lundin Mining", MIN: "Mineral Resources", MMI: "Metro Mining", NEM: "Newmont", NIC: "Nickel Industries", NST: "Northern Star Resources",
  RIO: "Rio Tinto", RMS: "Ramelius Resources", S32: "South32", SCCO: "Southern Copper", SFR: "Sandfire Resources", VALE: "Vale",
};

// One colour per commodity, so copper is always copper-coloured
const COLOURS = {
  "copper": "#c78f58", "iron ore": "#a5523f", "steelmaking coal": "#4a7ba6", "energy coal": "#cbd5e0", "gold": "#ecd566",
  "silver": "#cbd5e0", "zinc": "#b072a4", "nickel": "#4da382", "molybdenum": "#8379c4", "not broken out": "#3d3c42",
  "aluminium": "#6fa3c9", "bauxite": "#e6d9c0", "alumina": "#5a5fb0", "lithium": "#8379c4",
};
const OTHER_COLOUR = "#88868e"; // lead, manganese and uranium


// ---------- Working out the numbers ----------

// Each company's own rows, so finding one doesn't search every company
const ROWS = Object.fromEntries(Object.keys(COMPANIES).map((ticker) => [ticker, DATA.filter((row) => row.ticker === ticker)]));

// Rows where every column matches, e.g. find({ ticker: "BHP", metric: "revenue" })
function find(filters) {
  return (ROWS[filters.ticker] ?? DATA).filter((row) => Object.keys(filters).every((column) => row[column] === filters[column]));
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
  const listed = rows.reduce((sum, row) => sum + row.value, 0);
  const revenue = Math.max(get(ticker, "revenue", rows[0].year), listed); // Lundin and Mineral Resources list less than their revenue, First Quantum a little more
  const parts = ABOUT[ticker].markets.split(", ").map((name) => ({ name, share: oneDecimal((rows.find((row) => row.name === name).value / revenue) * 100) }));
  const rest = oneDecimal(100 - parts.reduce((sum, part) => sum + part.share, 0));
  if (rest > 0) parts.push({ name: "Other", share: rest });
  return parts;
}

// Latitude to a height on the map. World maps in this style (Mercator) stretch the far north and south
const mapHeight = (latitude) => (-Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) * 180) / Math.PI;

// "Pilbara, Australia", but only "Western Australia" when the region already says the country
const place = (mine) => (!mine.region ? mine.country : mine.region.endsWith(mine.country) ? mine.region : `${mine.region}, ${mine.country}`);

// Zooms the map in on a company's mines, and says where each numbered pin goes
function mineMap(ticker) {
  const [width, height, gap] = [440, 236, 20]; // the map's size in index.html, and the space each pin needs
  const spots = MINES[ticker].map((mine) => ({ x: mine.longitude, y: mapHeight(mine.latitude) }));
  const [left, right] = [Math.min(...spots.map((spot) => spot.x)), Math.max(...spots.map((spot) => spot.x))];
  const [top, bottom] = [Math.min(...spots.map((spot) => spot.y)), Math.max(...spots.map((spot) => spot.y))];
  // How many degrees wide the map is: the mines plus a margin, but at least 40 so you can tell which country it is
  const degrees = Math.min(360, Math.max(40, (right - left) * 1.3, ((bottom - top) * 1.4 * width) / height));
  const zoom = width / degrees;
  const startX = Math.min(180 - degrees, Math.max(-180, (left + right - degrees) / 2)); // never past the edge of the world
  const startY = Math.min(75 - height / zoom, (top + bottom - height / zoom) / 2); // 75 is just below South America

  const pins = spots.map((spot) => ({ x: (spot.x - startX) * zoom, y: (spot.y - startY) * zoom }));
  const real = pins.map((pin) => ({ ...pin }));
  // Mines close together would hide each other, so push their pins apart a little at a time
  for (let round = 0; round < 200; round++) {
    for (let a = 0; a < pins.length; a++) {
      for (let b = a + 1; b < pins.length; b++) {
        const [x, y] = [pins[b].x - pins[a].x, pins[b].y - pins[a].y];
        const distance = Math.hypot(x, y) || 0.01;
        if (distance >= gap) continue;
        const push = (gap - distance) / 2 / distance;
        pins[a].x -= x * push; pins[a].y -= y * push;
        pins[b].x += x * push; pins[b].y += y * push;
      }
    }
  }
  return { zoom, startX, startY, pins: pins.map((pin, i) => ({ ...pin, realX: real[i].x, realY: real[i].y })) };
}

const produces = (ticker) => newestBy("commodity", find({ ticker, metric: "production" }));

function sells(ticker) {
  const { parts, rest } = revenueSplit(ticker);
  let names = parts.map((part) => part.name).filter((name) => name !== "not broken out");
  if (rest > 50) names = produces(ticker).map((row) => row.commodity); // South32: the split misses most of what it sells
  return capitalise(names.join(", "));
}

const output = (commodity) => newestBy("ticker", find({ commodity, metric: "production" })).sort((a, b) => b.value - a.value);
// What our miners produce that has no world output or price figure, so no button
function withoutWorldFigures() {
  const names = new Set(DATA.filter((row) => row.metric === "production").map((row) => row.commodity));
  for (const market of MARKETS) names.delete(market.commodity);
  return [...names].filter((name) => output(name).length > 0).sort();
}
// The miners that produce a metal, or all of them
const minersOf = (commodity) => (commodity === "all" ? Object.keys(COMPANIES) : output(commodity).map((row) => row.ticker));
const ofMetal = (rows, commodity) => { const tickers = minersOf(commodity); return rows.filter((row) => tickers.includes(row.ticker)); };
const minerWord = (commodity, count) => `${commodity === "all" ? "" : `${commodity} `}${count === 1 ? "miner" : "miners"}`; // "copper miners"
const ranking = () => newestBy("ticker", find({ metric: "ebitda_margin" })).sort((a, b) => b.value - a.value);

const SIZE = 8.5; // bigger number, bigger circles

// A big circle for each metal's world market, with its miners' small circles inside. r is the radius, x and y the middle
function bubbles(markets) {
  const metals = markets.map((market) => {
    const r = Math.sqrt(market.value) * SIZE; // the square root, because people compare circles by area
    const miners = output(market.commodity).map((row) => {
      const share = (row.value / market.output) * 100; // % of world output
      return { ...row, share, r: r * Math.sqrt(share / 100) };
    });
    d3.packSiblings(miners); // reads each r, and adds an x and y so none overlap
    const room = r - d3.packEnclose(miners).r - 3; // how far the miners can move down, to make space for the metal's name
    return { ...market, r, miners, room };
  });
  d3.packSiblings(metals); // the same again for the big circles
  for (const metal of metals) [metal.x, metal.y] = [metal.y, metal.x]; // on its side, because the page is wider than it is tall
  return metals;
}

// Each metal's prices divided by its mid-cycle price, so 1 is normal. Highest newest price first
function priceStrips(metals) {
  const strips = metals.map((metal) => {
    const newest = metal.prices[metal.prices.length - 1];
    const times = metal.prices.map((row) => row.price / metal.mid_cycle);
    return { ...metal, newest, times, now: newest.price / metal.mid_cycle, bad: metal.bad_price / metal.mid_cycle };
  });
  return strips.sort((a, b) => b.now - a.now);
}

// How far along a chart a number goes, from 0 to 100. Math.log gives every doubling the same space
function logScale(all) {
  const first = Math.log(Math.min(...all) / 1.05); // 5% of space at each end
  const last = Math.log(Math.max(...all) * 1.05);
  return (times) => ((Math.log(times) - first) / (last - first)) * 100;
}
const priceScale = (strips) => logScale(strips.flatMap((strip) => [...strip.times, strip.bad]));

const usesAverage = (metal) => metal.mid_cycle_source === "ten-year average"; // silver, because Fitch gives it no mid-cycle price
const priceTitle = (strip) => `${capitalise(strip.commodity)} is ${strip.now.toFixed(1)}x its ${usesAverage(strip) ? "ten-year average" : "mid-cycle price"}`;

const SLUMP = 0.75; // a deep slump is a year that averages 25% or more below the start

// The average price of a number of months, up to and including this one
const averageTo = (prices, end, months) => prices.slice(end - months + 1, end + 1).reduce((sum, row) => sum + row.price, 0) / months;

// One loan for every month that has 12 months of prices before it and enough years after it
function loans(prices, years) {
  const average = (end) => averageTo(prices, end, 12);
  const list = [];
  for (let start = 11; start + years * 12 < prices.length; start++) {
    const line = []; // the average each month, compared with the start: 1 is the same, 0.75 is 25% lower
    for (let month = 0; month <= years * 12; month++) line.push(average(start + month) / average(start));
    const separateYears = line.filter((_, month) => month > 0 && month % 12 === 0); // month 12 is the average of year 1, month 24 of year 2...
    list.push({ from: prices[start].month, line, lowest: Math.min(...separateYears) });
  }
  return list;
}

// Each metal's loans, its worst one, and the % that hit a deep slump. Highest % first
function slumps(history, years) {
  const metals = history.map(({ commodity, prices }) => {
    const all = loans(prices, years);
    const worst = all.reduce((a, b) => (b.lowest < a.lowest ? b : a));
    return { commodity, loans: all, worst, share: (all.filter((loan) => loan.lowest <= SLUMP).length / all.length) * 100 };
  });
  const most = Math.max(...metals.map((metal) => metal.loans.length));
  for (const metal of metals) metal.fullHistory = metal.loans.length === most; // not iron ore, which starts later
  return metals.sort((a, b) => b.share - a.share);
}

// "Deep slumps hit 49% of 5-year iron ore loans and 45% of nickel loans"
function slumpTitle(metals, years, commodity = "all") {
  const picked = metals.find((metal) => metal.commodity === commodity);
  if (picked) return `Deep slumps hit ${picked.share.toFixed(0)}% of ${years}-year ${commodity} loans`;
  const [first, second] = metals;
  return `Deep slumps hit ${first.share.toFixed(0)}% of ${years}-year ${first.commodity} loans and ${second.share.toFixed(0)}% of ${second.commodity} loans`;
}

const HIGH = 1.5; // times its ten-year average. A loan made at this or more was made at a high price

// Every month with ten years of prices behind it: the price against that ten-year average, and whether the 5-year loan made then met a deep slump.
// The loans are the same ones as in the deep slumps chart. slump is null if the 5 years aren't over
function pricedLoans(prices) {
  const made = loans(prices, 5);
  return prices.slice(119).map(({ month, price }, i) => {
    const loan = made.find((row) => row.from === month);
    return { month, ratio: price / averageTo(prices, i + 119, 120), slump: loan ? loan.lowest <= SLUMP : null };
  });
}

const LOANS = HISTORY.map(({ commodity, prices }) => ({ commodity, months: pricedLoans(prices) }));

// How many loans were made between two price levels, and how many of them met a deep slump
function countLoans(commodity, from, to) {
  const months = LOANS.filter((metal) => commodity === "all" || metal.commodity === commodity).flatMap((metal) => metal.months);
  const made = months.filter((row) => row.slump !== null && row.ratio >= from && row.ratio < to);
  return { all: made.length, hit: made.filter((row) => row.slump).length };
}

// "39% of loans made at high prices met a deep slump, against 12% at low prices"
function loanTitle(commodity) {
  const high = countLoans(commodity, HIGH, Infinity);
  const low = countLoans(commodity, 0, 1);
  if (commodity !== "all") return high.all === 0 ? `No ${commodity} loan was made at a high price` : `${capitalise(commodity)}: ${high.hit} of ${high.all} loans made at high prices met a deep slump`;
  const share = ({ hit, all }) => `${((hit / all) * 100).toFixed(0)}%`;
  return `${share(high)} of loans made at high prices met a deep slump, against ${share(low)} at low prices`;
}

const GUIDE = CUT_OFFS.debt.red;
const DEBT = "net_debt_calculated_to_ebitda";

// Each miner's five years of net debt / EBITDA. over is true if any year was above 3x
function debtLines() {
  return Object.keys(COMPANIES).map((ticker) => {
    const years = find({ ticker, metric: DEBT });
    return { ticker, years, over: years.some((row) => row.value > GUIDE) };
  });
}

function debtTitle(lines, commodity = "all") {
  const over = lines.filter((line) => line.over).length;
  return over === 0 ? `No ${commodity} miner went over ${GUIDE}x in five years` : `${over} of ${lines.length} ${minerWord(commodity, lines.length)} went over ${GUIDE}x in five years`;
}
const partOfYear = (row) => row.warning.includes("part of the year"); // EBITDA has only some months of a mine it bought or sold
const mainMetal = (ticker) => revenueSplit(ticker).parts[0].name;

// The lowest limit that applies on a date or later. Nothing if there isn't one to compare with
function limitOn(ticker, date) {
  const rows = LIMITS.filter((row) => row.ticker === ticker); // oldest first
  const started = rows.filter((row) => row.applies_from <= date).length;
  const current = rows.slice(Math.max(started - 1, 0)); // a newer limit replaces the one before it
  return current.filter((row) => row.limit !== null && row.status !== "waived").sort((a, b) => a.limit - b.limit)[0];
}

// How far EBITDA could fall before each miner reaches its limit. Least room first
function debtRoom(date) {
  const rows = [];
  for (const ticker of Object.keys(COMPANIES)) {
    const limit = limitOn(ticker, date);
    if (!limit) continue;
    const year = latestYear(ticker);
    const onTotal = limit.measure === "debt to EBITDA"; // Vale's limit is on all its debt, without taking off cash
    const ratio = onTotal ? get(ticker, "total_debt", year) / get(ticker, "ebitda", year) : get(ticker, DEBT, year);
    rows.push({ ticker, year, ratio, onTotal, limit, room: (1 - ratio / limit.limit) * 100 });
  }
  return rows.sort((a, b) => a.room - b.room);
}

// "Nickel Industries has only 9% room before its limit"
function roomTitle(commodity) {
  const [least] = ofMetal(debtRoom(BUILD_DATE), commodity);
  return least ? `${COMPANIES[least.ticker]} has ${least.room < CUT_OFFS.room.amber ? "only " : ""}${least.room.toFixed(0)}% room before its limit` : `No ${commodity} miner publishes a limit to compare`;
}

// Each miner's cost and price, only when the metal, year and unit all match. room is how far the price could fall before it only covers the cost, in %
function costPairs(rows, sales) {
  const pairs = [];
  for (const cost of rows.filter((row) => row.metric === "unit_cost")) {
    const price = rows.find((row) => row.metric === "realised_price" && ["ticker", "commodity", "year", "unit"].every((column) => row[column] === cost[column]));
    if (!price) continue;
    const { ticker, commodity, year, unit, cost_basis, note } = cost;
    const sale = sales.find((row) => row.ticker === ticker && row.commodity === commodity);
    const sold = sale !== undefined && sale.date > cost.year_end; // an older sale was a different mine
    pairs.push({ name: `${ticker} ${commodity}`, ticker, commodity, year, unit, cost_basis, note, priceNote: price.note, cost: cost.value, price: price.value, room: (1 - cost.value / price.value) * 100, sold });
  }
  return pairs;
}

// Moves heights apart, a little at a time, until each is at least gap from the next. They must be in order
function spread(heights, gap) {
  const moved = [...heights];
  for (let round = 0; round < 200; round++) {
    for (let i = 1; i < moved.length; i++) {
      const push = Math.max(0, gap - (moved[i] - moved[i - 1])) / 2;
      moved[i - 1] -= push;
      moved[i] += push;
    }
  }
  return moved;
}

const PAIRS = costPairs(COSTS, SALES);
const RECENT = 2025; // older pairs are only listed
const metalOrder = (commodity) => (MARKETS.findIndex((market) => market.commodity === commodity) + 1) || 99; // the same order as the buttons, then metals with no button

// The newest pair for each miner and metal, least room first
const newestPairs = () => newestBy("name", PAIRS).sort((a, b) => a.room - b.room);

// "AISC, net of by-product credits" becomes "full running cost, after by-product sales"
function costWords(basis) {
  let words = "unclear";
  if (basis.startsWith("AISC")) words = "full running cost";
  else if (basis.startsWith("all-in")) words = "all-in cost";
  else if (basis.startsWith("C1") || basis.includes("cash cost")) words = "mine cost only";
  else if (basis.includes("unit cost")) words = "company's own measure"; // BHP and South32, neither C1 nor AISC
  if (basis.includes(", net of")) words += ", after by-product sales";
  if (basis.includes("net or gross unclear")) words += ", by-products unclear";
  return words;
}
const isFullCost = (pair) => /^(AISC|all-in)/.test(pair.cost_basis);

const pairName = (pair) => `${COMPANIES[pair.ticker]} ${pair.commodity}`;

// The price room of a miner's main metal, in its first and newest years. Nothing without a recent pair
function mainRoom(ticker) {
  const pairs = PAIRS.filter((pair) => pair.ticker === ticker && pair.commodity === mainMetal(ticker)); // oldest first
  const [first, newest] = [pairs[0], pairs[pairs.length - 1]];
  return newest?.year >= RECENT ? { ticker, first, newest, fell: first.room - newest.room } : undefined;
}

// The main metal whose room fell most. Not a mine that was sold
const mostFallen = () => Object.keys(COMPANIES).map(mainRoom).filter((row) => row && !row.newest.sold).sort((a, b) => b.fell - a.fell)[0];

// The rows of the cost chart, least room first, except that the miner in the heading goes on top. Sold mines are kept apart
function costRows(commodity) {
  const wanted = newestPairs().filter((pair) => commodity === "all" || pair.commodity === commodity);
  const recent = wanted.filter((pair) => pair.year >= RECENT);
  const top = mostFallen().newest.name;
  const isTop = (pair) => commodity === "all" && pair.name === top;
  const pairs = recent.filter((pair) => !pair.sold).sort((a, b) => isTop(b) - isTop(a)); // everything else stays in order
  return { pairs, sold: recent.filter((pair) => pair.sold), older: wanted.filter((pair) => pair.year < RECENT) };
}

// "Champion Iron's room fell from 69% to 33%", or the miner with the least room for one metal
function costTitle(commodity) {
  if (commodity !== "all") {
    const [least] = costRows(commodity).pairs;
    return least ? `${COMPANIES[least.ticker]} has the least ${commodity} room, at ${least.room.toFixed(0)}%` : `No room to compare for ${commodity}`;
  }
  const { ticker, first, newest } = mostFallen();
  return `${COMPANIES[ticker]}'s room fell from ${first.room.toFixed(0)}% to ${newest.room.toFixed(0)}%`;
}

// One line per miner, for every metal where at least one miner has two years
function costTrends() {
  const metals = [...new Set(PAIRS.map((pair) => pair.commodity))].sort((a, b) => metalOrder(a) - metalOrder(b));
  return metals.map((commodity) => {
    const pairs = PAIRS.filter((pair) => pair.commodity === commodity);
    const lines = [...new Set(pairs.map((pair) => pair.ticker))].map((ticker) => pairs.filter((pair) => pair.ticker === ticker));
    return { commodity, lines };
  }).filter((metal) => metal.lines.some((line) => line.length > 1));
}

const PERIODS = { debt_due_1y: "Within 1 year", debt_due_1_to_5y: "1 to 5 years", debt_due_after_5y: "After 5 years" };
const MOST_COVER = 5; // longer bars stop here, or the small ones would be too short to see

// How many times each miner's cash and undrawn bank loans cover the debt due within a year. Least cover first
function debtCover(miners) {
  return miners.filter((miner) => miner.debt_due_1y.value > 0).map((miner) => {
    const { debt_due_1y: due, cash, undrawn_facilities: loans } = miner;
    const cashOnly = loans.value === null || loans.unit !== cash.unit; // not published, or in another currency
    const undrawn = cashOnly ? 0 : loans.value;
    return { ...miner, cashOnly, undrawn, needsLoans: due.value > cash.value, cover: (cash.value + undrawn) / due.value };
  }).sort((a, b) => a.cover - b.cover);
}

// "Every miner could cover the next year's debt, but 1 of 25 would need its undrawn bank loans"
function coverTitle(miners, commodity = "all") {
  const rows = debtCover(miners);
  const short = rows.filter((row) => row.cover < 1).length;
  const needLoans = rows.filter((row) => row.needsLoans && row.cover >= 1).length;
  const start = short === 0 ? `Every ${minerWord(commodity, 1)} could cover the next year's debt` : `${short} of ${miners.length} ${minerWord(commodity, miners.length)} couldn't cover the next year's debt`;
  if (needLoans === 0) return short === 0 ? `${start} with cash alone` : start;
  return `${start}, ${short === 0 ? "but" : "and"} ${needLoans} of ${miners.length} would need ${needLoans === 1 ? "its" : "their"} undrawn bank loans`;
}

// How each miner's debt splits into the three periods, in %. Most due within a year first. Leaves out miners with no debt or no split
function debtSplit(miners) {
  return miners.map((miner) => {
    const values = Object.keys(PERIODS).map((period) => miner[period].value);
    const total = values.includes(null) ? null : values.reduce((a, b) => a + b);
    return { ...miner, total, shares: total ? values.map((value) => (value / total) * 100) : [] };
  }).filter((miner) => miner.total).sort((a, b) => b.shares[0] - a.shares[0]);
}

// "Metro Mining has 77% of its debt due within a year"
function dueTitle(commodity) {
  const [most] = debtSplit(ofMetal(DEBT_DUE, commodity));
  return most ? `${COMPANIES[most.ticker]} has ${most.shares[0].toFixed(0)}% of its debt due within a year` : `No ${commodity} miner publishes when its debt falls due`;
}

const debtType = (miner) => (miner.debt_due_1y.note.startsWith("INCLUDES INTEREST") ? "includes interest" : "loan amount only");
const refinancedSince = (miner) => miner.refinancing.date > miner.year_end;

// What a price fall does to each miner. My estimate: volumes and costs stay the same, and every product falls together
function newestFigures(ticker) {
  const year = latestYear(ticker);
  return { year, revenue: get(ticker, "revenue", year), ebitda: get(ticker, "ebitda", year), netDebt: get(ticker, "net_debt_calculated", year) };
}

// In trouble = it has net debt, and after the fall its EBITDA is gone or its debt is over the line
function afterFall(ticker, fall) {
  const { revenue, ebitda, netDebt } = newestFigures(ticker);
  const left = ebitda - (fall / 100) * revenue;
  return { left, ratio: netDebt / left, trouble: netDebt > 0 && (left <= 0 || netDebt / left > GUIDE) };
}

const inTrouble = (fall) => Object.keys(COMPANIES).filter((ticker) => afterFall(ticker, fall).trouble);

const ifFall = (fall) => `If prices ${fall === 0 ? "don't fall" : `fall ${fall}%`}`;

// "If prices fall 20%, 5 of 25 miners are in trouble"
function troubleTitle(fall) {
  const count = inTrouble(fall).length;
  return `${ifFall(fall)}, ${count} of ${Object.keys(COMPANIES).length} miners ${count === 1 ? "is" : "are"} in trouble`;
}

// "Iron ore: 2 of its miners are in trouble": the metal with the most, all of them if they tie, or only the picked one
function metalTitle(fall, commodity) {
  const metals = MARKETS.filter((market) => commodity === "all" || market.commodity === commodity)
    .map((market) => ({ name: market.commodity, count: output(market.commodity).filter((row) => afterFall(row.ticker, fall).trouble).length }));
  const most = Math.max(...metals.map((metal) => metal.count));
  if (most === 0) return commodity === "all" ? "No metal has a miner in trouble" : `${capitalise(commodity)}: none of its miners are in trouble`;
  const names = metals.filter((metal) => metal.count === most).map((metal) => metal.name);
  const last = names.pop(); // "gold, copper and nickel"
  const are = most === 1 ? "is" : "are";
  return names.length === 0 ? `${capitalise(last)}: ${most} of its miners ${are} in trouble` : `${capitalise(names.join(", "))} and ${last}: ${most} of the miners in each ${are} in trouble`;
}

// "Also in trouble: Metro Mining (bauxite, no world figures yet)": the ones with no circle
function withoutCircle(fall) {
  const drawn = new Set(MARKETS.flatMap((market) => output(market.commodity)).map((row) => row.ticker));
  const names = inTrouble(fall).filter((ticker) => !drawn.has(ticker)).map((ticker) => `${COMPANIES[ticker]} (${mainMetal(ticker)}, no world figures yet)`);
  return names.length ? `Also in trouble: ${names.join(", ")}` : "";
}

// Finds a place for each ticker that doesn't fit in its circle: the nearest one that covers no circle, name or other ticker.
// circles, names and view are all in the drawing's own units, and size is the height of the letters
function tickerSpots(circles, names, size, view) {
  const taken = [...names]; // boxes, each with its middle and half its width and height
  const clear = (circle, x, y, space = 0) => Math.hypot(circle.x - x, circle.y - y) > circle.r + space;
  const between = (number, low, high) => Math.min(high, Math.max(low, number));
  return circles.filter((circle) => circle.outside).map((circle) => {
    const [w, h] = [circle.ticker.length * size * 0.36, size * 0.55];
    const others = circles.filter((other) => other !== circle);
    for (let gap = size * 0.5; gap < size * 20; gap += size * 0.25) {
      for (let turn = 0; turn < 24; turn++) {
        const [across, down] = [Math.cos((turn * Math.PI) / 12), Math.sin((turn * Math.PI) / 12)];
        const at = (distance) => [circle.x + across * (circle.r + distance), circle.y + down * (circle.r + distance)]; // this far from the circle's edge
        const [x, y] = at(gap + Math.min(w / Math.abs(across), h / Math.abs(down))); // the middle of the word, so the line stops at its edge
        const inView = x - w > view.x && x + w < view.x + view.width && y - h > view.y && y + h < view.y + view.height;
        const free = inView && taken.every((box) => Math.abs(box.x - x) > box.w + w || Math.abs(box.y - y) > box.h + h)
          && circles.every((other) => clear(other, between(other.x, x - w, x + w), between(other.y, y - h, y + h), size * 0.15))
          && others.every((other) => [0, 0.25, 0.5, 0.75, 1].every((part) => clear(other, ...at(gap * part)))); // the line covers nobody either
        if (!free) continue;
        taken.push({ x, y, w, h });
        return { ticker: circle.ticker, x, y, w, h, from: at(0), to: at(gap) };
      }
    }
    return { ticker: circle.ticker, x: circle.x, y: circle.y, w, h, from: [0, 0], to: [0, 0] }; // no space anywhere, so on top of its circle
  });
}

// The price fall, in %, that takes a miner's debt to the line. Below 0 if it's already over, and null if it has net cash
function fallToLine(ticker) {
  const { revenue, ebitda, netDebt } = newestFigures(ticker);
  return netDebt > 0 ? ((ebitda - netDebt / GUIDE) / revenue) * 100 : null;
}

// How many times a miner's cash flow would cover its mine spending after a price fall. Below 1 it can't pay for it
function spendingCover(ticker, fall) {
  const year = latestYear(ticker);
  return (get(ticker, "operating_cash_flow", year) - (fall / 100) * get(ticker, "revenue", year)) / get(ticker, "capex", year);
}

// "First Quantum's cash includes US$1bn paid up front for future gold. Without it, its cover today is 0.95x, not 1.84x."
function upFrontNote({ ticker, year, value, metal }) {
  const cash = get(ticker, "operating_cash_flow", year);
  const cover = (money) => `${(money / get(ticker, "capex", year)).toFixed(2)}x`;
  return `${COMPANIES[ticker].replace(" Minerals", "")}'s cash includes US$${value / 1000}bn paid up front for future ${metal}. Without it, its cover today is ${cover(cash - value)}, not ${cover(cash)}.`;
}

// "If prices fall 20%, 14 of 25 miners can't cover their mine spending"
function spendingTitle(fall, commodity) {
  const miners = minersOf(commodity);
  const short = miners.filter((ticker) => spendingCover(ticker, fall) < 1).length;
  if (short === 0) return `${ifFall(fall)}, every ${minerWord(commodity, 1)} can cover its mine spending`;
  return `${ifFall(fall)}, ${short} of ${miners.length} ${minerWord(commodity, miners.length)} can't cover ${short === 1 ? "its" : "their"} mine spending`;
}

// How far each metal's average price over the newest 12 months would fall to reach its bad price. 0.31 is 31%
function badFall(commodity) {
  const { prices } = HISTORY.find((metal) => metal.commodity === commodity);
  return 1 - PRICES.find((metal) => metal.commodity === commodity).bad_price / averageTo(prices, prices.length - 1, 12);
}

// The most debt / EBITDA a client can have and still be at the line once the price is bad. Never below zero
const safeDebt = (commodity, margin) => Math.max(0, GUIDE * (1 - badFall(commodity) / (margin / 100)));

// "At bad prices, the example client fits 1 of 7 metals"
function safeTitle(margin, debt, commodity) {
  if (commodity === "all") return `At bad prices, the example client fits ${MARKETS.filter((market) => debt <= safeDebt(market.commodity, margin)).length} of ${MARKETS.length} metals`;
  const room = safeDebt(commodity, margin) - debt;
  return `At a bad ${commodity} price, the example client ${room >= 0 ? `has ${room.toFixed(1)}x of room` : `owes ${(-room).toFixed(1)}x too much`}`;
}

// Every miner with net debt, smallest fall first
const falls = () => Object.keys(COMPANIES).map((ticker) => ({ ticker, fall: fallToLine(ticker) })).filter((row) => row.fall !== null).sort((a, b) => a.fall - b.fall);

// "Champion Iron reaches 3x if prices fall 13.5%": the first one that isn't over already
function fallTitle(commodity = "all") {
  const rows = ofMetal(falls(), commodity);
  const next = rows.find((row) => row.fall >= 0);
  if (!next) return rows.length ? `Every ${commodity} miner with net debt is already over ${GUIDE}x` : `No ${commodity} miner has net debt`;
  return `${COMPANIES[next.ticker]} reaches ${GUIDE}x if prices fall ${next.fall.toFixed(1)}%`;
}

// "Room grew for all 7 gold miners and shrank for all 3 iron ore miners", or a count for one metal. Leaves out miners whose figures stopped early
function trendTitle(commodity) {
  const metals = costTrends().map((metal) => {
    const lines = metal.lines.filter((line) => line.length > 1 && line[line.length - 1].year >= RECENT);
    return { commodity: metal.commodity, all: lines.length, grew: lines.filter((line) => line[line.length - 1].room > line[0].room).length };
  }).sort((a, b) => b.all - a.all);
  if (commodity !== "all") {
    const metal = metals.find((row) => row.commodity === commodity);
    return metal?.all ? `Room grew for ${metal.grew} of ${metal.all} ${commodity} ${metal.all === 1 ? "miner" : "miners"}` : `No room to compare for ${commodity}`;
  }
  const grew = metals.find((metal) => metal.all > 0 && metal.grew === metal.all);
  const shrank = metals.find((metal) => metal.all > 0 && metal.grew === 0);
  const parts = [grew && `grew for all ${grew.all} ${grew.commodity} miners`, shrank && `shrank for all ${shrank.all} ${shrank.commodity} miners`].filter(Boolean);
  return parts.length ? `Room ${parts.join(" and ")}` : "Room went both ways in every metal";
}

const FUTURES = 10000;
const DRAWN = 200; // how many of them the big chart draws
const SEED = 2027; // the same seed gives the same futures every time

// Five more ways to run the futures. Each changes one thing, to show how much the answer depends on my choices
const WAYS = [
  { words: "Shorter blocks, 1 month", block: 1 },
  { words: "Longer blocks, 24 months", block: 24 },
  { words: "Keeping the past trend", trend: true },
  { words: "Only the older half of the prices", to: 0.5 },
  { words: "Only the newer half of the prices", from: 0.5 },
];

// Random numbers from 0 to 1 that always come in the same order (a well-known short recipe called mulberry32)
function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mix = Math.imul(seed ^ (seed >>> 15), seed | 1);
    mix ^= mix + Math.imul(mix ^ (mix >>> 7), mix | 61);
    return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
  };
}

// 10,000 made-up five years for one metal. Each is five random blocks of 12 real months in a row, with the metal's average change taken out.
// Gives the lowest 12-month average in each, compared with the newest 12 real months, and the full line for the ones to draw.
// The options are for WAYS: block is the months in each block, trend keeps the average change in, and from and to pick a part of the changes (0.5 is halfway)
function runFutures(prices, { block = 12, trend = false, from = 0, to = 1 } = {}) {
  const real = prices.map((row) => row.price);
  const all = real.slice(1).map((price, i) => Math.log(price / real[i]));
  const changes = all.slice(all.length * from, all.length * to); // slice rounds down, so the halves never overlap
  const average = trend ? 0 : changes.reduce((a, b) => a + b) / changes.length;
  const moves = changes.map((change) => Math.exp(change - average)); // what to multiply the price by each month
  const past = real.slice(-12);
  const start = past.reduce((a, b) => a + b); // the newest 12 months added up
  const random = randomFrom(SEED);
  const lowest = [];
  const lines = [];
  for (let n = 0; n < FUTURES; n++) {
    const months = [...past]; // the first averages still include real months
    const line = [1];
    let total = start;
    while (line.length <= 60) { // line starts with one number, then gets 60 months
      const first = Math.floor(random() * (moves.length - block + 1)); // the month this block starts in
      for (let month = 0; month < block && line.length <= 60; month++) { // the last block is cut short if it doesn't fit
        months.push(months[months.length - 1] * moves[first + month]);
        total += months[months.length - 1] - months[months.length - 13]; // adds the new month and drops the oldest
        line.push(total / start);
      }
    }
    lowest.push(Math.min(...line.slice(1)));
    if (n < DRAWN) lines.push(line);
  }
  return { lowest, lines, start: start / 12 };
}

// The client's debt passes the line when the average price is below this part of where it started: 0.75 is a 25% fall
const clientLine = (margin, debt) => 1 - (margin / 100) * (1 - debt / GUIDE);
const overLine = (future, line) => (future.lowest.filter((low) => low < line).length / FUTURES) * 100;
const futureTitle = (commodity, share) => `10,000 futures: ${commodity} goes over ${GUIDE}x in about ${share.toFixed(0)}%`;

// "31% to 50%": the lowest and highest of all the ways to run it. "Still 0%" if they are the same
function rangeWords(shares) {
  const [low, high] = [Math.min(...shares), Math.max(...shares)].map((share) => share.toFixed(0));
  return low === high ? `Still ${low}%` : `${low}% to ${high}%`;
}

// "Silver starts 32% below its 12-month average": why a metal goes over so often. Nothing if it starts less than 10% below
function startNote(commodity, prices) {
  const newest = prices.slice(-12).map((row) => row.price);
  const below = (1 - newest[11] / (newest.reduce((a, b) => a + b) / 12)) * 100;
  return below >= 10 ? `${capitalise(commodity)} starts ${below.toFixed(0)}% below its 12-month average` : "";
}

// "Silver goes over 3x most often", or "Copper goes over 3x in 45%, 4th of 7 metals". shares has one row per metal, highest first
function oftenTitle(shares, commodity) {
  const place = shares.findIndex((row) => row.commodity === commodity);
  if (place < 0) return `${capitalise(shares[0].commodity)} goes over ${GUIDE}x most often`;
  const ending = ["st", "nd", "rd"][place] ?? "th";
  return `${capitalise(commodity)} goes over ${GUIDE}x in ${shares[place].share.toFixed(0)}%, ${place + 1}${ending} of ${shares.length} metals`;
}

// The futures chart runs from 80% lower to 95% higher. 0 is the top and 100 the bottom
const [FUTURE_TOP, FUTURE_BOTTOM] = [Math.log(1.95), Math.log(0.2)];
const futureHeight = (times) => ((FUTURE_TOP - Math.log(times)) / (FUTURE_TOP - FUTURE_BOTTOM)) * 100;

// How many futures had their lowest point at each height, smoothed a little. 100 steps from the top to the bottom, and the most is 1
function hill(lowest) {
  let steps = Array(101).fill(0);
  for (const low of lowest) steps[Math.min(100, Math.round(futureHeight(low)))] += 1;
  for (let round = 0; round < 4; round++) steps = steps.map((count, i) => ((steps[i - 1] ?? 0) + 2 * count + (steps[i + 1] ?? 0)) / 4);
  const most = Math.max(...steps);
  return steps.map((count) => count / most);
}

// The four tests. Each gives red, amber, clear, or grey when there is nothing to compare
const under = (value, cutOff) => (value < cutOff.red ? "red" : value < cutOff.amber ? "amber" : "clear");

function debtLevel(newest, highest) {
  if (newest === null) return "grey"; // EBITDA was zero or negative
  if (newest > CUT_OFFS.debt.red) return "red";
  return newest > CUT_OFFS.debt.amber || highest > CUT_OFFS.debt.red ? "amber" : "clear";
}

const roomLevel = (room) => (room === undefined ? "grey" : under(room, CUT_OFFS.room));
const coverLevel = (cover) => (cover === undefined ? "clear" : under(cover, CUT_OFFS.cover)); // no cover means nothing is due

const fallLevel = (fall) => (fall === null ? "clear" : under(fall, CUT_OFFS.fall)); // null is net cash. Already over the line is below 0, so it's red

// Any red or two ambers needs a closer look, and one amber is one to watch
function verdict(levels) {
  const count = (level) => levels.filter((other) => other === level).length;
  const [reds, ambers] = [count("red"), count("amber")];
  return { reds, ambers, words: reds > 0 || ambers > 1 ? "Closer look" : ambers === 1 ? "Watch" : "" };
}

// Every miner with a red or an amber, most reds first, then most ambers
function closerLook(date) {
  const rooms = debtRoom(date);
  const covers = debtCover(DEBT_DUE);
  return debtLines().map(({ ticker, years }) => {
    const newest = years[years.length - 1];
    const highest = years.reduce((a, b) => (b.value > a.value ? b : a));
    const room = rooms.find((row) => row.ticker === ticker);
    const cover = covers.find((row) => row.ticker === ticker);
    const fall = fallToLine(ticker);
    const levels = { debt: debtLevel(newest.value, highest.value), room: roomLevel(room?.room), cover: coverLevel(cover?.cover), fall: fallLevel(fall) };
    return { ticker, newest, highest, room, cover, fall, levels, ...verdict(Object.values(levels)) };
  }).filter((row) => row.words !== "").sort((a, b) => b.reds - a.reds || b.ambers - a.ambers);
}

// "4 of 25 miners need a closer look"
function closerTitle(rows, commodity = "all") {
  const count = ofMetal(rows, commodity).filter((row) => row.words === "Closer look").length;
  const all = minersOf(commodity).length;
  return count === 0 ? `No ${minerWord(commodity, 1)} needs a closer look` : `${count} of ${all} ${minerWord(commodity, all)} ${count === 1 ? "needs" : "need"} a closer look`;
}

// "Ramelius Resources has the best EBITDA margin, at 62%"
function marginTitle(commodity) {
  const [best] = ofMetal(ranking(), commodity);
  return `${COMPANIES[best.ticker]} has the best EBITDA margin${commodity === "all" ? "" : ` of our ${commodity} miners`}, at ${best.value.toFixed(0)}%`;
}


// ---------- Putting them on the page ----------

const withCommas = (number) => number.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function fill(id, html) {
  document.getElementById(id).innerHTML = html;
}

const monthName = (month) => new Date(month).toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" }); // "2026-11" becomes November 2026

const numberColour = (commodity) => (commodity === "iron ore" ? "white" : "#18181a"); // white is easier to read on iron ore's dark red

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

  const map = mineMap(ticker);
  const colours = MINES[ticker].map((mine) => `--pin: ${COLOURS[mine.commodity] || OTHER_COLOUR}; --number: ${numberColour(mine.commodity)}`);
  document.getElementById("world").setAttribute("transform", `scale(${map.zoom}) translate(${-map.startX} ${-map.startY}) scale(0.1)`); // 0.1 because world.js is in tenths of a degree
  fill("pins", map.pins.map((pin, i) => `<path data-mine="${i + 1}" d="M${pin.x} ${pin.y}L${pin.realX} ${pin.realY}"/>`).join("") // a line back to the real spot, for pins that were pushed
    + map.pins.map((pin, i) => `<g data-mine="${i + 1}" style="${colours[i]}"><circle cx="${pin.x}" cy="${pin.y}" r="9"/><text x="${pin.x}" y="${pin.y}">${i + 1}</text></g>`).join(""));
  fill("mines", MINES[ticker].map((mine, i) => `<li data-mine="${i + 1}"><i style="${colours[i]}">${i + 1}</i><div>${mine.mine}${mine.share < 100 ? ` (${mine.share}%)` : ""}<small>${capitalise(mine.commodity)} · ${place(mine)}</small></div></li>`).join(""));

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

// Lights up one mine on the map and in the list, and dims the rest. No number puts them all back to normal
function highlight(number) {
  for (const item of document.querySelectorAll("[data-mine]")) {
    item.classList.toggle("lit", item.dataset.mine === number);
    item.classList.toggle("dim", number !== undefined && item.dataset.mine !== number);
  }
}

// ---------- The Industry page ----------

// Each metal's colour is set in industry.css, so it can follow the computer's light or dark setting
const tint = (commodity) => `var(--${commodity.replaceAll(" ", "-")})`;
const nameOf = (ticker, words = "") => `<span><span class="who">${COMPANIES[ticker]}</span>${words ? ` <small>${words}</small>` : ""}</span>`; // its red ring, if it's in trouble, goes after its name

// Shows a note beside the mouse or finger, or under whatever the Tab key is on
function showTip(words, item, event) {
  const tip = document.getElementById("tip");
  if (tip.innerHTML !== words) tip.innerHTML = words;
  tip.hidden = false;
  const box = item.getBoundingClientRect();
  const [x, below, above] = event.type === "focusin" ? [box.left, box.bottom + 8, box.top - 8] : [event.clientX + 14, event.clientY + 16, event.clientY - 12];
  const { clientWidth, clientHeight } = document.documentElement;
  const y = below + tip.offsetHeight < clientHeight - 8 ? below : above - tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(x, clientWidth - tip.offsetWidth - 8)) + scrollX}px`; // never off the screen
  tip.style.top = `${Math.max(8, y) + scrollY}px`;
}

const hideTip = () => { document.getElementById("tip").hidden = true; };

// Gives a chart its notes. describe(event) returns the item and its words, or nothing
function addTips(id, describe) {
  const chart = document.getElementById(id);
  chart.classList.add("tips");
  for (const action of ["mousemove", "focusin", "click"]) { // mouse, keyboard and phone
    chart.addEventListener(action, (event) => {
      const [item, words] = describe(event) || [];
      if (words) showTip(words, item, event);
      else hideTip();
    });
  }
  for (const action of ["mouseleave", "focusout"]) chart.addEventListener(action, () => { describe(); hideTip(); });
}

const ZOOMED = 300; // a picked metal is drawn as if its radius was 300, whatever its real size
const marketSize = (metal) => `US$${metal.value.toFixed(0)}bn`;
const marketSum = (metal) => `${capitalise(metal.commodity)}'s world market: ${marketSize(metal)} a year<small>${metal.output.toLocaleString("en")} ${metal.output_unit} a year × ${metal.price.toLocaleString("en")} ${metal.price_unit}</small>`;
const worldShare = (miner) => (miner.share < 0.1 ? "under 0.1%" : `${miner.share.toFixed(1)}%`);

// Draws every circle once. After that, picking a metal only moves the view
function drawBubbles() {
  fill("bubbles", bubbles(MARKETS).map((metal) => {
    const miners = metal.miners.map((miner) => {
      const zoomed = (miner.r / metal.r) * ZOOMED; // its radius once its metal is picked. Names go where they fit
      let label = "";
      if (zoomed > 19) label += `<text class="${zoomed > 26 ? "raised" : ""} ${miner.r > 19 ? "" : "late"}" x="${miner.x}" y="${miner.y}">${miner.ticker}</text>`;
      if (zoomed > 26) label += `<text class="share late" x="${miner.x}" y="${miner.y}">${worldShare(miner)}</text>`;
      return `<g class="miner" data-ticker="${miner.ticker}" data-note="${COMPANIES[miner.ticker]}: ${worldShare(miner)} of the world's ${metal.commodity}, ${fy(miner.year)}"><circle cx="${miner.x}" cy="${miner.y}" r="${miner.r}"/>${label}</g>`;
    }).join("");
    return `<g class="metal ${metal.r > 100 ? "large" : ""}" data-metal="${metal.commodity}" data-note="${marketSum(metal)}" transform="translate(${metal.x} ${metal.y})" style="--metal: ${tint(metal.commodity)}; --number: ${numberColour(metal.commodity)}; --room: ${metal.room}px">
      <circle r="${metal.r}"/><text class="name" y="${-metal.r}">${capitalise(metal.commodity)}</text><text class="money" y="${-metal.r}">${marketSize(metal)}</text><g class="miners">${miners}</g></g>`;
  }).join("") + `<g class="tickers"></g>`);
}

let view = null; // where the camera is going, or has stopped
let camera = null; // the part of the drawing you can see now
let frame = 0;

// Moves the view smoothly from where it is now. label is how big the text is drawn, and detail goes from 0 (all) to 1 (zoomed in)
function moveCamera(target) {
  const svg = document.getElementById("bubbles");
  const from = camera || target; // the first time there is nothing to move from
  const time = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 800; // milliseconds
  const start = performance.now();
  const step = (now) => {
    const done = Math.min(1, Math.max(0, (now - start) / time));
    const eased = done * done * (3 - 2 * done); // starts and ends gently
    const width = from.width * (target.width / from.width) ** eased; // the same % each moment, so the zoom looks steady
    const part = from.width === target.width ? eased : (width - from.width) / (target.width - from.width);
    camera = {};
    for (const key of Object.keys(target)) camera[key] = from[key] + (target[key] - from[key]) * part;
    svg.setAttribute("viewBox", `${camera.x} ${camera.y} ${camera.width} ${camera.height}`);
    svg.style.setProperty("--label", camera.label);
    svg.style.setProperty("--detail", camera.detail);
    svg.classList.toggle("moving", done < 1); // hides the tickers beside the circles until it stops
    if (done < 1) frame = requestAnimationFrame(step);
  };
  cancelAnimationFrame(frame); // in case it is still moving to the last pick
  step(start);
}

// Names every miner in trouble on the circles: inside its circle if it fits, or beside it with a thin line
function showTickers(commodity) {
  const svg = document.getElementById("bubbles");
  if (svg.clientWidth === 0) return; // the Industry page is hidden
  const size = Math.max(13 * view.label, (13 * view.width) / svg.clientWidth); // at least 13 pixels tall on any screen
  svg.style.setProperty("--ring-text", size / view.label);
  const metals = bubbles(MARKETS).filter((metal) => commodity === "all" || metal.commodity === commodity);
  const circles = metals.flatMap((metal) => metal.miners.map(({ ticker, x, y, r }) => {
    const outside = afterFall(ticker, sliderFall()).trouble && r < size * 1.46;
    svg.querySelector(`[data-metal="${metal.commodity}"] [data-ticker="${ticker}"]`).classList.toggle("outside", outside);
    return { ticker, r, outside, x: metal.x + x, y: metal.y + y + Math.min(22 * view.label, metal.room) }; // the same move down as .miners in industry.css
  }));
  const names = metals.map((metal) => ({ x: metal.x, y: metal.y - metal.r + 24 * view.label, w: metal.commodity.length * 7 * view.label, h: 24 * view.label }));
  svg.querySelector(".tickers").innerHTML = tickerSpots(circles, names, size, view)
    .map((spot) => `<path d="M${spot.from}L${spot.to}"/><text x="${spot.x}" y="${spot.y}">${spot.ticker}</text>`).join("");
}

// The view for one metal, or for all of them
function showBubbles(commodity) {
  const metals = bubbles(MARKETS);
  const picked = metals.find((metal) => metal.commodity === commodity); // nothing for "all"
  const seen = picked ? [picked] : metals;
  const [x, y] = [Math.min(...seen.map((metal) => metal.x - metal.r)), Math.min(...seen.map((metal) => metal.y - metal.r))];
  const [right, bottom] = [Math.max(...seen.map((metal) => metal.x + metal.r)), Math.max(...seen.map((metal) => metal.y + metal.r))];
  view = { x, y, width: right - x, height: bottom - y, label: picked ? picked.r / ZOOMED : 1, detail: picked ? 1 : 0 };
  moveCamera(view);
  fill("bubbles-month", monthName(MARKETS[0].price_month));

  const svg = document.getElementById("bubbles");
  svg.setAttribute("aria-label", seen.map((metal) => `${capitalise(metal.commodity)} ${marketSize(metal)}`).join(", "));
  svg.classList.toggle("zoomed", picked !== undefined);
  for (const metal of svg.querySelectorAll(".metal")) metal.classList.toggle("away", picked !== undefined && metal.dataset.metal !== commodity);
}

// "Gold: 3,821 USD per oz. Mid-cycle 2,300, bad price 2,300"
function priceNote(strip) {
  const { price_unit } = MARKETS.find((market) => market.commodity === strip.commodity);
  const number = (price) => price.toLocaleString("en");
  return `${capitalise(strip.commodity)}: ${number(strip.newest.price)} ${price_unit}. ${usesAverage(strip) ? "10-year average" : "Mid-cycle"} ${number(strip.mid_cycle)}, bad price ${number(strip.bad_price)}`;
}

// Draws one row per metal, once. Everything is in %, so the chart grows to the height of the circles beside it
function drawPrices() {
  const strips = priceStrips(PRICES);
  const scale = priceScale(strips);
  const line = (name, times, top, bottom) => `<line class="${name}" x1="${scale(times)}%" x2="${scale(times)}%" y1="${top}%" y2="${bottom}%"/>`;
  const inOrder = MARKETS.map((market) => strips.find((strip) => strip.commodity === market.commodity)); // the same order as the buttons
  const tall = 90 / inOrder.length; // the rows fill the middle 90%, between the two labels
  const rows = inOrder.map((strip, i) => {
    const average = usesAverage(strip);
    const sameAsNormal = strip.bad_price === strip.mid_cycle; // its triangle is hollow
    return `<g class="strip" data-strip="${strip.commodity}" data-note="${priceNote(strip)}" tabindex="0" role="img" aria-label="${priceNote(strip)}" style="--metal: ${tint(strip.commodity)}"><svg y="${5 + i * tall}%" width="100%" height="${tall}%">
      <rect class="behind" x="-96" width="100%" height="100%"/>
      <text class="strong" x="-96" y="50%" dy="${average ? -3 : 5}">${capitalise(strip.commodity)}</text>${average ? `<text x="-96" y="50%" dy="14">10-yr average</text>` : ""}
      ${strip.times.map((times) => line("month", times, 26, 74)).join("")}${line("halo", strip.now, 14, 86)}${line("newest", strip.now, 14, 86)}
      <svg x="${scale(strip.bad)}%" y="26%"><path class="bad ${sameAsNormal ? "open" : ""}" d="M-6 -12H6L0 -3Z"/></svg></svg></g>`;
  });
  const guide = (name, times, label, y) => line(name, times, 4, 95) + `<text class="middle" x="${scale(times)}%" y="${y}%">${label}</text>`;
  fill("strips", guide("normal", 1, "Mid-cycle", 2.4) + guide("double", 2, "2x", 99) + rows.join(""));
  fill("prices-months", monthName(strips[0].newest.month));
}

// Highlights the picked metal's row and fades the others. "All" leaves them all as they are
function showPrices(commodity) {
  for (const strip of document.querySelectorAll(".strip")) strip.classList.toggle("dim", commodity !== "all" && MARKETS.some((market) => market.commodity === commodity) && strip.dataset.strip !== commodity);
}

// Draws one small chart per metal. Each is 1 wide per month and 100 tall, then stretched to fit the page
function showSlumps(years) {
  for (const button of document.querySelectorAll("#slump-years button")) button.setAttribute("aria-pressed", button.value === String(years));
  const metals = slumps(HISTORY, years);
  const scale = logScale(metals.flatMap((metal) => metal.loans.flatMap((loan) => [Math.min(...loan.line), Math.max(...loan.line)]))); // one scale for every chart
  const height = (times) => (100 - scale(times)).toFixed(1); // 0 is the top
  const draw = (name, loan) => `<path class="${name}" d="M${loan.line.map((times, month) => `${month} ${height(times)}`).join("L")}"/>`;
  const across = (name, times) => `<path class="${name}" d="M0 ${height(times)}H${years * 12}"/>`;

  fill("slumps", metals.map((metal) => {
    const some = metal.loans.filter((_, i) => i % 4 === 0); // every fourth line is enough to see the shape. The % counts them all
    const safe = some.filter((loan) => loan.lowest > SLUMP);
    const hit = some.filter((loan) => loan.lowest <= SLUMP);
    const share = `${metal.share.toFixed(0)}%`;
    const label = `${capitalise(metal.commodity)}: ${share} of loans hit a deep slump. The worst started in ${monthName(metal.worst.from)}, and its lowest year was ${((1 - metal.worst.lowest) * 100).toFixed(0)}% below the start`;
    return `<li tabindex="0" data-metal="${metal.commodity}" data-note="${label}" style="--metal: ${tint(metal.commodity)}"><p><span>${capitalise(metal.commodity)}${metal.fullHistory ? "" : `<small>since ${metal.loans[0].from.slice(0, 4)}</small>`}</span><b>${share}</b></p>
      <svg viewBox="0 0 ${years * 12} 100" preserveAspectRatio="none" role="img" aria-label="${label}">
      ${safe.map((loan) => draw("safe", loan)).join("")}${hit.map((loan) => draw("hit", loan)).join("")}${across("start", 1)}${across("limit", SLUMP)}${draw("worst", metal.worst)}</svg></li>`;
  }).join(""));
}

// One bar per miner with net debt: how far prices can fall before it reaches the line. The mark is the slider
function drawFalls() {
  const rows = falls();
  const widest = rows[rows.length - 1].fall;
  document.getElementById("falls").style.setProperty("--widest", widest);
  fill("falls", rows.map(({ ticker, fall }) => `<li tabindex="0" data-ticker="${ticker}" style="--metal: ${tint(mainMetal(ticker))}">${nameOf(ticker)}<b>${fall < 0 ? "Over now" : `${fall.toFixed(1)}%`}</b>
    <div class="bar"><div style="width: ${(Math.max(0, fall) / widest) * 100}%"></div><i class="slider-mark"></i></div></li>`).join(""));
}

// "Champion Iron, FY26: net debt CAD 783.7m, EBITDA CAD 499.3m, revenue CAD 1,769.7m", then the ratio after the fall
function fallNote(ticker, fall) {
  const { year, revenue, ebitda, netDebt } = newestFigures(ticker);
  const money = (value) => amount({ value, unit: currency(ticker) });
  const { left, ratio } = afterFall(ticker, fall);
  return `${COMPANIES[ticker]}, ${fy(year)}: net debt ${money(netDebt)}, EBITDA ${money(ebitda)}, revenue ${money(revenue)}<small>If prices fall ${fall}%: ${left <= 0 ? "no EBITDA left" : `EBITDA ${money(left)}, debt ${ratio.toFixed(1)}x`}</small>`;
}

const debtRow = (ticker, year) => find({ ticker, metric: DEBT, year })[0];

const startName = (date) => (date.slice(8) > "01" ? dayName(date) : monthName(date)); // "2026-12-31" becomes 31 December 2026, but "2027-07-01" becomes July 2027
const limitWords = (limit) => `limit ${limit.limit}x ${limit.applies_from ? `from ${startName(limit.applies_from)}` : "(start date not published)"}`;

// "First Quantum Minerals, FY24: 3.72x, limit 3.5x from July 2027", then any warning in grey
function debtNote(ticker, year, ratio) {
  const limit = limitOn(ticker, BUILD_DATE);
  const words = limit ? `${limitWords(limit)}${limit.measure === "debt to EBITDA" ? " on total debt" : ""}` : "no published limit on net debt to EBITDA";
  const { warning } = debtRow(ticker, year);
  return `${COMPANIES[ticker]}, ${fy(year)}: ${ratio.toFixed(2)}x, ${words}${warning ? `<small>${warning}</small>` : ""}`;
}

const PHONE = "(max-width: 820px)"; // one column, the same as in industry.css

// Draws the five years of debt once. Going across is in %, and going down is in pixels
function drawDebt() {
  const lines = debtLines().sort((a, b) => a.over - b.over); // the coloured ones last, so they are on top
  const rows = lines.flatMap((line) => line.years);
  const [first, last] = [Math.min(...rows.map((row) => row.year)), Math.max(...rows.map((row) => row.year))];
  const values = rows.filter((row) => row.value !== null).map((row) => row.value);
  const [top, bottom] = [Math.max(...values) + 0.3, Math.min(...values) - 0.3];
  const tall = matchMedia(PHONE).matches ? 250 : 430;
  document.getElementById("debt").style.height = `${tall + 30}px`; // and a row for the years
  const x = (year) => `${((year - first) / (last - first)) * 100}%`;
  const y = (ratio) => ((top - ratio) / (top - bottom)) * tall;
  const across = (name, ratio) => `<line class="${name}" x2="100%" y1="${y(ratio)}" y2="${y(ratio)}"/><text class="${name}-label" x="-10" y="${y(ratio) + 5}" text-anchor="end">${ratio}x</text>`;

  const miners = lines.map(({ ticker, years, over }) => {
    const joins = years.slice(1).map((row, i) => {
      const before = years[i]; // a blank year has no line to it or from it
      return row.value === null || before.value === null ? "" : `<line x1="${x(before.year)}" x2="${x(row.year)}" y1="${y(before.value)}" y2="${y(row.value)}"/>`;
    });
    const points = years.filter((row) => row.value !== null).map((row, i, all) => // Tab goes to the newest year, then the arrow keys move along the line
      `<circle class="${partOfYear(row) ? "hollow" : ""}" cx="${x(row.year)}" cy="${y(row.value)}" r="${over ? 4.5 : 3}" tabindex="${i === all.length - 1 ? 0 : -1}" role="img" aria-label="${debtNote(ticker, row.year, row.value).replace("<small>", ". ").replace("</small>", "")}" data-year="${row.year}"/>`);
    return `<g class="debt ${over ? "over" : ""}" data-ticker="${ticker}" style="--metal: ${tint(mainMetal(ticker))}">${joins.join("")}${points.join("")}</g>`;
  });

  // The names go at the end of the coloured lines, pushed down if they would touch
  let lowest = 0;
  const ends = lines.filter((line) => line.over).map(({ ticker, years }) => ({ ticker, ...years[years.length - 1] })).sort((a, b) => b.value - a.value);
  const names = ends.map(({ ticker, year, value }) => {
    lowest = Math.max(y(value) + 5, lowest + 18);
    return `<svg class="debt-name" data-ticker="${ticker}" x="${x(year)}" y="${lowest}"><text class="strong long" x="12">${COMPANIES[ticker]}</text><text class="strong short" x="12">${ticker}</text></svg>`;
  });
  const years = Array.from({ length: last - first + 1 }, (_, i) => `<text class="middle" x="${x(first + i)}" y="${tall + 22}">${fy(first + i)}</text>`);
  fill("debt", across("zero", 0) + across("guide", GUIDE) + miners.join("") + years.join("") + names.join(""));
  fill("over-key", `Went over ${GUIDE}x`);
}

// Draws a bar for each miner's newest ratio, with a mark at its limit
function drawRoom() {
  const rows = debtRoom(BUILD_DATE);
  const widest = Math.max(...rows.flatMap((row) => [row.ratio, row.limit.limit])) * 1.05;
  const place = (ratio) => `${(Math.max(0, ratio) / widest) * 100}%`;
  fill("room", rows.map(({ ticker, year, ratio, onTotal, limit, room }) => {
    const mark = limit.applies_from <= BUILD_DATE ? "limit-mark" : "later-mark";
    return `<li tabindex="0" data-ticker="${ticker}" data-year="${year}" data-ratio="${ratio}" style="--metal: ${tint(mainMetal(ticker))}">${nameOf(ticker, `${ratio.toFixed(2)}x${onTotal ? " on total debt" : ""}, ${limitWords(limit)}`)}<b>${room.toFixed(0)}%</b>
      <div class="bar"><div style="width: ${place(ratio)}"></div><i class="${mark}" style="left: ${place(limit.limit)}"></i></div></li>`;
  }).join(""));
  fill("room-date", dayName(BUILD_DATE));
}

// Describes one year of one miner, and makes its line stand out. No dot puts everything back
function describeDebt(dot) {
  const ticker = dot?.parentNode.dataset.ticker;
  for (const line of document.querySelectorAll(".debt")) line.classList.toggle("lit", line.dataset.ticker === ticker);
  for (const other of document.querySelectorAll("#debt circle")) other.classList.toggle("here", other === dot);
  const year = Number(dot?.dataset.year);
  return dot && [dot, debtNote(ticker, year, debtRow(ticker, year).value)];
}

// The dots are small and close together, so use whichever is nearest to the mouse or finger. The Tab key is already on one
function nearestDot(event, chart) {
  if (!chart || event.type === "focusin") return event?.target.closest("circle") || undefined;
  const distance = (dot) => {
    const box = dot.getBoundingClientRect();
    return Math.hypot(box.x + box.width / 2 - event.clientX, box.y + box.height / 2 - event.clientY);
  };
  return [...chart.querySelectorAll("circle")].reduce((a, b) => (distance(b) < distance(a) ? b : a));
}

// The left and right arrow keys move to the dot before or after this one
function moveAlong(event) {
  const next = { ArrowLeft: "previousElementSibling", ArrowRight: "nextElementSibling" }[event.key];
  const dot = next && event.target[next];
  if (dot?.matches("circle")) dot.focus();
}

// Fades the metals that aren't picked, and the miners that don't produce it
function showMiners(commodity) {
  for (const item of document.querySelectorAll("#slumps [data-metal], #loans [data-metal], #safe [data-metal]")) {
    item.classList.toggle("picked", item.dataset.metal === commodity);
    item.classList.toggle("dim", commodity !== "all" && item.dataset.metal !== commodity);
  }
  const makers = minersOf(commodity);
  for (const item of document.querySelectorAll("#debt [data-ticker], #room [data-ticker], #falls [data-ticker], .due [data-ticker], #closer [data-ticker], #spending [data-ticker], #ranking [data-ticker]")) {
    const makesIt = commodity !== "all" && makers.includes(item.dataset.ticker);
    item.classList.toggle("picked", makesIt);
    item.classList.toggle("dim", commodity !== "all" && !makesIt);
  }
}

// Shows all of a long list, or only its first 8 rows, or 4 on a phone
function shorten(button, short) {
  const list = document.getElementById(button.dataset.list);
  const count = list.children.length;
  list.classList.toggle("short", short);
  button.hidden = count <= (matchMedia(PHONE).matches ? 4 : 8);
  button.textContent = short ? `Show all ${count}` : "Show fewer";
}

// "Newmont zinc, FY25: cost 0.98, price 1.23 USD per lb. Room 20%, full running cost", then the notes
function costNote(pair) {
  const number = (value) => value.toLocaleString("en", { maximumFractionDigits: 2 });
  return `${pairName(pair)}, ${fy(pair.year)}: cost ${number(pair.cost)}, price ${number(pair.price)} ${pair.unit}. Room ${pair.room.toFixed(1)}%, ${costWords(pair.cost_basis)}`;
}

// One row per miner and metal, least room first. The price is always 100, so the dot is the cost as a % of the price
function drawCosts(commodity) {
  const { pairs, sold, older } = costRows(commodity);
  const widest = Math.max(100, ...pairs.map((pair) => 100 - pair.room));
  const place = (percent) => (Math.max(0, percent) / widest) * 100;
  fill("costs", pairs.map((pair) => {
    const cost = place(100 - pair.room);
    return `<li tabindex="0" data-ticker="${pair.ticker}" data-pair="${PAIRS.indexOf(pair)}" style="--metal: ${tint(pair.commodity)}">${nameOf(pair.ticker, `${pair.commodity}, ${costWords(pair.cost_basis)}`)}<b>${pair.room.toFixed(0)}%</b>
      <div class="bar"><i class="cost-room" style="left: ${Math.min(cost, place(100))}%; width: ${Math.abs(place(100) - cost)}%"></i><i class="cost-dot ${isFullCost(pair) ? "" : "hollow"}" style="left: ${cost}%"></i><i class="price-mark" style="left: ${place(100)}%"></i></div></li>`;
  }).join(""));
  fill("costs-sold", sold.length === 0 ? "" : `Mine since sold: ${sold.map((pair) => `${pairName(pair)} (${pair.room.toFixed(0)}% room)`).join(", ")}`);
  fill("costs-older", older.length === 0 ? "" : `No recent pair: ${older.map((pair) => `${pairName(pair)} (${fy(pair.year)}${pair.sold ? ", sold" : ""})`).join(", ")}.`);
  fill("costs-none", pairs.length ? "" : `No miner here publishes a recent cost and price for ${commodity}.`);
}

// One small chart per metal, or a tall one for the picked metal. Across is in % and down is in pixels, like the debt chart
function drawTrends(commodity) {
  const all = costTrends();
  const metals = all.filter((metal) => commodity === "all" || metal.commodity === commodity);
  const years = all.flatMap((metal) => metal.lines.flat()).map((pair) => pair.year);
  const [first, last] = [Math.min(...years), Math.max(...years)];
  const x = (year) => `${((year - first) / (last - first)) * 100}%`;
  const tall = commodity === "all" ? 130 : 330;
  fill("trends", metals.map(({ commodity: metal, lines }) => {
    const rooms = lines.flat().map((pair) => pair.room);
    const [top, bottom] = [Math.max(100, ...rooms) + 8, Math.min(0, ...rooms) - 4]; // always shows 0% and 100%
    const y = (room) => ((top - room) / (top - bottom)) * tall;
    const guide = (room) => `<line class="zero" x2="100%" y1="${y(room)}" y2="${y(room)}"/>`;
    const miners = lines.map((line) => {
      const joins = line.slice(1).map((pair, i) => (pair.year - line[i].year > 1 ? "" // a missing year is a gap
        : `<line x1="${x(line[i].year)}" x2="${x(pair.year)}" y1="${y(line[i].room)}" y2="${y(pair.room)}"/>`));
      const dots = line.map((pair, i) => `<circle cx="${x(pair.year)}" cy="${y(pair.room)}" r="2.5" tabindex="${i === line.length - 1 ? 0 : -1}" role="img" aria-label="${costNote(pair)}" data-pair="${PAIRS.indexOf(pair)}"/>`);
      return `<g class="trend" data-ticker="${line[0].ticker}">${joins.join("")}${dots.join("")}</g>`;
    });
    // Names go in a column on the right, spread apart if they would touch, with a thin line back to the last dot
    const ends = lines.map((line) => line[line.length - 1]);
    const column = ends.filter((pair) => pair.year >= RECENT).sort((a, b) => b.room - a.room);
    const heights = spread(column.map((pair) => y(pair.room)), 14);
    const leaders = column.map((pair, i) => `<line class="leader" x1="${x(pair.year)}" x2="100%" y1="${y(pair.room)}" y2="${y(pair.room)}"/>
      <svg x="100%"><line class="leader" x2="10" y1="${y(pair.room)}" y2="${heights[i]}"/></svg>`);
    const names = column.map((pair, i) => `<svg x="100%"><text class="strong" x="13" y="${heights[i] + 5}">${pair.ticker}</text></svg>`);
    for (const pair of ends.filter((end) => end.year < RECENT)) { // stopped early, so the name goes where it stopped: above the top line, or below any other
      const isTop = lines.flat().every((other) => other.year !== pair.year || other.room <= pair.room);
      names.push(`<svg x="${x(pair.year)}" y="${y(pair.room) + (isTop ? -7 : 17)}"><text class="strong" x="${isTop ? 0 : -8}">${pair.ticker}</text></svg>`); // a little left, clear of the next dot
    }
    const label = (room) => `<text y="${y(room) - 4}">${room}%</text>`;
    return `<li style="--metal: ${tint(metal)}"><p>${capitalise(metal)}</p>
      <svg tabindex="-1" role="group" aria-label="${capitalise(metal)}: room each year" height="${tall + 22}">${guide(0)}${guide(100)}${leaders.join("")}${miners.join("")}${label(0)}${label(100)}${names.join("")}
      <text y="${tall + 18}">${fy(first)}</text><text x="100%" y="${tall + 18}" text-anchor="end">${fy(last)}</text></svg></li>`;
  }).join(""));
  document.getElementById("trends").classList.toggle("one", commodity !== "all");
}

// The cost, price and full notes for a row or a dot. Nothing puts the lines back
function describePair(item) {
  for (const line of document.querySelectorAll(".trend")) line.classList.toggle("lit", item !== undefined && line.contains(item));
  const pair = PAIRS[item?.dataset.pair];
  return pair && [item, `${costNote(pair)}<small>Cost: ${pair.note}</small><small>Price: ${pair.priceNote}</small>`];
}

// "USD 1,747m". Tiny amounts keep a second decimal
const amount = ({ value, unit }) => `${unit.slice(0, 3)} ${value.toLocaleString("en", { maximumFractionDigits: value < 1 ? 2 : 1 })}m`;
const dayName = (date) => `${Number(date.slice(8))} ${monthName(date)}`; // "2025-12-31" becomes 31 December 2025
const times = (cover) => `${cover.toLocaleString("en", { minimumFractionDigits: cover < 10 ? 1 : 0, maximumFractionDigits: cover < 10 ? 1 : 0 })}x`;
const refinancingNote = (miner) => `<small>${refinancedSince(miner) ? "Update" : "Refinancing"}, ${dayName(miner.refinancing.date)}: ${miner.refinancing.text}</small>`;

// A note without what the page already says: the type of debt, and that leases are left out. Nothing if that was all
function shortNote(name, note) {
  const rest = note.replace(/^(INCLUDES INTEREST|PRINCIPAL ONLY)\. ?/, "").replace(/(Excludes|Leaves out) leases\. ?/, "").trim();
  return rest === "" ? "" : `<small>${name}: ${rest}</small>`;
}

// The sum behind one miner's cover, then its refinancing and the notes
function coverNote(miner) {
  const { cashOnly, cover } = debtCover([miner])[0];
  const { debt_due_1y: due, cash, undrawn_facilities: loans } = miner;
  const undrawn = loans.value === null ? "undrawn loans not published" : `undrawn loans ${amount(loans)}${cashOnly ? " (another currency, so not counted)" : ""}`;
  return `${COMPANIES[miner.ticker]}, ${dayName(miner.year_end)}: ${amount(due)} due within a year. Cash ${amount(cash)}, ${undrawn}. Cover ${times(cover)}`
    + `${refinancingNote(miner)}${shortNote("Debt", due.note)}${shortNote("Cash", cash.note)}${shortNote("Undrawn loans", loans.note)}`;
}

// What one miner owes in each period, then its refinancing and the notes
function splitNote(miner) {
  const { shares } = debtSplit([miner])[0];
  const periods = Object.entries(PERIODS);
  const amounts = periods.map(([period, name], i) => `${name.toLowerCase()} ${amount(miner[period])} (${shares[i].toFixed(0)}%)`);
  const notes = periods.filter(([period], i) => i === 0 || miner[period].note !== miner[periods[i - 1][0]].note); // the same note only shows once
  return `${COMPANIES[miner.ticker]}, ${dayName(miner.year_end)}: ${amounts.join(", ")}`
    + refinancingNote(miner) + notes.map(([period, name]) => shortNote(name, miner[period].note)).join("");
}

// One row per miner: its name and labels, a number, and a bar
function dueRow(miner, labels, number, words, bar) {
  const marks = [...labels, debtType(miner), ...(refinancedSince(miner) ? ["refinanced since"] : [])];
  return `<li tabindex="0" data-ticker="${miner.ticker}" style="--metal: ${tint(mainMetal(miner.ticker))}">${nameOf(miner.ticker, marks.join(", "))}<b>${number}</b>
    <div class="bar" role="img" aria-label="${words}">${bar}</div></li>`;
}

// Draws the grid of miners that need a closer look. Each box has a symbol as well as a colour
function drawCloser() {
  const rows = closerLook(BUILD_DATE);
  const signs = { red: "▲", amber: "◆", clear: "✓", grey: "–" };
  const box = (level, number, words, name = "") => `<td class="${level}"><span class="sign" role="img" aria-label="${level}">${signs[level]}</span> <b>${number}</b><small class="${name}">${words}</small></td>`;
  fill("closer", rows.map(({ ticker, newest, highest, room, cover, fall, levels, words }) => {
    const miner = DEBT_DUE.find((row) => row.ticker === ticker);
    const since = refinancedSince(miner);
    const wasHigh = newest.value <= GUIDE && highest.value > GUIDE; // only amber because of an earlier year
    const fallWords = fall === null ? ["Net cash", ""] : fall < 0 ? [`Over ${GUIDE}x`, "before any fall"] : [`${fall.toFixed(1)}%`, ""];
    return `<tr data-ticker="${ticker}"><th scope="row"><button class="who">${COMPANIES[ticker]}</button><small>${words}${since ? ", refinanced since" : ""}</small>${since ? `<small class="update">${miner.refinancing.text}</small>` : ""}</th>`
      + box(levels.debt, newest.value === null ? "No ratio" : `${newest.value.toFixed(2)}x`, wasHigh ? `was ${highest.value.toFixed(2)}x in ${fy(highest.year)}` : fy(newest.year), wasHigh ? "was" : "")
      + box(levels.room, room ? `${room.room.toFixed(0)}%` : "", room ? limitWords(room.limit) : "no limit to compare")
      + box(levels.cover, cover ? times(cover.cover) : "", !cover ? "nothing due" : cover.cashOnly ? "cash only" : "")
      + box(levels.fall, ...fallWords) + "</tr>";
  }).join(""));
  const { debt, room, cover, fall } = CUT_OFFS;
  const tests = [
    ["Debt", `over ${debt.red}x`, `over ${debt.amber}x, or over ${debt.red}x in any of five years`],
    ["Room before the limit", `under ${room.red}%`, `under ${room.amber}%`],
    ["Cover for the next year", `under ${cover.red}x`, `under ${cover.amber}x`],
    [`Price fall to reach ${GUIDE}x`, `under ${fall.red}%, or over now`, `under ${fall.amber}%`],
  ].map(([name, red, amber]) => [name, `${signs.red} ${red} ${signs.amber} ${amber}`]);
  fill("closer-tests", `<th scope="col">Miner</th>${tests.map(([name, rule]) => `<th scope="col">${name}<small>${rule}</small></th>`).join("")}`);
  fill("closer-rules", tests.map(([name, rule]) => `${name}: ${rule}`).join("<br>")); // a phone has no space for them above the grid
  fill("closer-rest", Object.keys(COMPANIES).length - rows.length);
}

// Draws both charts of when debt falls due
function drawDebtDue() {
  const names = (miners) => miners.map((miner) => COMPANIES[miner.ticker]).join(", ");
  fill("cover", debtCover(DEBT_DUE).map((row) => {
    const width = (value) => (Math.min(value / row.debt_due_1y.value, MOST_COVER) / MOST_COVER) * 100;
    const cash = width(row.cash.value);
    const loans = width(row.cash.value + row.undrawn) - cash; // whatever still fits after the cash
    const bar = `<div style="width: ${cash}%"></div>${loans > 0 ? `<div class="second" style="width: ${loans}%"></div>` : ""}<i class="limit-mark" style="left: ${100 / MOST_COVER}%"></i>`;
    return dueRow(row, row.cashOnly ? ["cash only"] : [], times(row.cover), `Covers the debt due within a year ${times(row.cover)}`, bar);
  }).join(""));
  fill("cover-none", `Nothing due within a year: ${names(DEBT_DUE.filter((miner) => miner.debt_due_1y.value === 0))}.`);

  const periods = Object.values(PERIODS);
  const split = debtSplit(DEBT_DUE);
  fill("due", split.map((row) => {
    const bar = row.shares.map((share, i) => (share > 0 ? `<div class="${["", "second", "third"][i]}" style="width: ${share}%"></div>` : "")).join("");
    const words = row.shares.map((share, i) => `${periods[i]} ${share.toFixed(0)}%`).join(", ");
    return dueRow(row, [], amount({ value: row.total, unit: row.cash.unit }), words, bar);
  }).join(""));
  const unsplit = DEBT_DUE.filter((miner) => Object.keys(PERIODS).some((period) => miner[period].value === null));
  const noDebt = DEBT_DUE.filter((miner) => Object.keys(PERIODS).every((period) => miner[period].value === 0));
  fill("due-none", `No debt: ${names(noDebt)}. Doesn't publish this split: ${names(unsplit)}.`);
}

const plotHeight = (computer, phone) => (matchMedia(PHONE).matches ? phone : computer);

// Names down the right side of a chart, spread apart if they would touch, each with a thin line back to its own height
function sideNames(rows) {
  const inOrder = [...rows].sort((a, b) => a.y - b.y);
  const heights = spread(inOrder.map((row) => row.y), 18);
  return inOrder.map((row, i) => `<svg x="100%"><g class="side" data-metal="${row.commodity}" data-note="${row.note}" tabindex="0" role="img" aria-label="${row.note.replace("<small>", ". ").replace("</small>", "")}" style="--metal: ${tint(row.commodity)}">
    <path d="M0 ${row.y}L12 ${heights[i]}"/><text class="strong" x="16" y="${heights[i] + 5}">${row.words}</text></g></svg>`).join("");
}

// Where a price level goes on the loans chart, in pixels from the top
const loanLevels = logScale(LOANS.flatMap((metal) => metal.months.map((row) => row.ratio)));
const loanY = (ratio, tall) => (1 - loanLevels(ratio) / 100) * tall;
const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1; // so months can be counted along the chart
const FIRST_LOAN = Math.min(...LOANS.map((metal) => monthNumber(metal.months[0].month)));
const LAST_LOAN = Math.max(...LOANS.map((metal) => monthNumber(metal.months[metal.months.length - 1].month)));

// "Copper, May 2006: 2.9x its ten-year average. A loan made then met a deep slump", then the metal's own share
function loanNote(commodity, { month, ratio, slump }) {
  const { all, hit } = countLoans(commodity, HIGH, Infinity);
  const then = slump === null ? "Too soon to know about a loan made then" : `A loan made then ${slump ? "met a deep slump" : "met no deep slump"}`;
  return `${capitalise(commodity)}, ${monthName(month)}: ${ratio.toFixed(2)}x its ten-year average. ${then}<small>${capitalise(commodity)} loans made at high prices: ${hit} of ${all} (${((hit / all) * 100).toFixed(0)}%) met one</small>`;
}

// One line per metal: grey, then dots where it's too soon to know, with the slumps drawn thick on top
function drawLoans() {
  const tall = plotHeight(420, 230);
  const span = LAST_LOAN - FIRST_LOAN;
  const spot = (row) => `${monthNumber(row.month) - FIRST_LOAN} ${loanY(row.ratio, tall).toFixed(1)}`;
  const path = (name, rows) => (rows.length ? `<path class="${name}" d="M${rows.map(spot).join("L")}${rows.length === 1 ? "h0" : ""}"/>` : "");
  const lines = LOANS.map(({ commodity, months }) => {
    const known = months.filter((row) => row.slump !== null);
    const runs = []; // months next to each other that all met a slump
    months.forEach((row, i) => {
      if (row.slump && months[i - 1]?.slump) runs[runs.length - 1].push(row);
      else if (row.slump) runs.push([row]);
    });
    return { grey: `<g data-metal="${commodity}">${path("known", known)}</g>`, colour: `<g data-metal="${commodity}" style="--metal: ${tint(commodity)}">${path("soon", months.slice(known.length - 1))}${runs.map((run) => path("met", run)).join("")}</g>` };
  });
  const across = (name, ratio, words) => `<line class="${name}" x2="100%" y1="${loanY(ratio, tall)}" y2="${loanY(ratio, tall)}"/><text x="-8" y="${loanY(ratio, tall) + 5}" text-anchor="end">${words}</text>`;
  const years = [2000, 2010, 2020].map((year) => `<text class="middle" x="${((year * 12 - FIRST_LOAN) / span) * 100}%" y="${tall + 20}">${year}</text>`);
  const ends = LOANS.map(({ commodity, months }) => {
    const newest = months[months.length - 1];
    return { commodity, y: loanY(newest.ratio, tall), words: `${capitalise(commodity)} ${newest.ratio.toFixed(1)}x`, note: loanNote(commodity, newest) };
  });
  document.getElementById("loans").style.height = `${tall + 26}px`;
  fill("loans", `<rect class="shade" width="100%" height="${loanY(HIGH, tall)}"/>${across("start", 1, "1x")}${across("zero", 2, "2x")}
    <svg width="100%" height="${tall}" viewBox="0 0 ${span} ${tall}" preserveAspectRatio="none">${lines.map((line) => line.grey).join("")}${lines.map((line) => line.colour).join("")}</svg>
    ${across("edge", HIGH, `${HIGH}x`)}<text class="strong" x="10" y="${loanY(HIGH, tall) - 10}">High</text>${years.join("")}${sideNames(ends)}<circle class="mark" r="5"/>`);
}

// The line nearest to the mouse or finger, in the month it is over. A name on the right has its words already
function describeLoan(event) {
  const chart = document.getElementById("loans");
  const mark = chart.querySelector(".mark");
  mark.classList.remove("on");
  const name = event?.target.closest("[data-note]");
  if (name) return [name, name.dataset.note];
  if (!event || event.type === "focusin") return undefined;
  const box = chart.getBoundingClientRect();
  const month = FIRST_LOAN + Math.round(((event.clientX - box.left) / box.width) * (LAST_LOAN - FIRST_LOAN));
  const tall = plotHeight(420, 230);
  const far = (point) => Math.abs(loanY(point.row.ratio, tall) - (event.clientY - box.top));
  const points = LOANS.filter((metal) => pickedMetal() === "all" || metal.commodity === pickedMetal())
    .map(({ commodity, months }) => ({ commodity, row: months[month - monthNumber(months[0].month)] })).filter((point) => point.row);
  if (points.length === 0) return undefined;
  const nearest = points.reduce((a, b) => (far(b) < far(a) ? b : a));
  mark.setAttribute("cx", `${((month - FIRST_LOAN) / (LAST_LOAN - FIRST_LOAN)) * 100}%`);
  mark.setAttribute("cy", loanY(nearest.row.ratio, tall));
  mark.style.setProperty("--metal", tint(nearest.commodity));
  mark.classList.add("on");
  return [mark, loanNote(nearest.commodity, nearest.row)];
}

const [MOST_SPENDING, LEAST_SPENDING] = [4, -2]; // the chart stops here, and an arrow marks anything further

// Where each red ring's ticker goes: below it and to the left, where the sticks before it have already ended. Lower if something is in the way.
// If that runs off the bottom, it goes to the right of the chart (aside). Sticks run from left to right, and everything is in pixels
function ringNames(sticks, tall) {
  const names = [];
  for (const { ticker, x, end, trouble } of sticks) {
    if (!trouble) continue;
    const left = x + 6 - ticker.length * 9; // about as far as the word reaches
    const above = [...sticks.filter((stick) => stick.x > left && stick.x <= x).map((stick) => stick.end), ...names.filter((name) => name.x + 8 > left).map((name) => name.y)];
    names.push({ ticker, x, end, y: Math.max(...above) + 13 });
  }
  names.filter((name) => name.y > tall).reverse().forEach((name, i) => Object.assign(name, { aside: true, y: tall - 5 - i * 13 }));
  return names;
}

// One stick per miner, from its cover today to its cover after the slider's price fall
function drawSpending() {
  const fall = sliderFall();
  const tall = plotHeight(330, 210);
  const y = (cover) => ((MOST_SPENDING - Math.min(MOST_SPENDING, Math.max(LEAST_SPENDING, cover))) / (MOST_SPENDING - LEAST_SPENDING)) * tall;
  const all = Object.keys(COMPANIES).map((ticker) => ({ ticker, metal: mainMetal(ticker), now: spendingCover(ticker, 0), after: spendingCover(ticker, fall) }));
  const size = (metal) => all.filter((row) => row.metal === metal).length;
  const group = (row) => (size(row.metal) > 2 ? row.metal : "other"); // one or two sticks are too narrow for a name
  const groups = [...new Set(all.map(group))].sort((a, b) => metalOrder(a) - metalOrder(b));
  const rows = groups.flatMap((name) => all.filter((row) => group(row) === name).sort((a, b) => b.after - a.after));
  const wide = 100 / rows.length; // %
  const point = (name, cover) => {
    if (cover > MOST_SPENDING) return `<path class="${name}" d="M-5 9L0 1L5 9Z"/>`; // an arrow up
    if (cover < LEAST_SPENDING) return `<path class="${name}" d="M-5 ${tall - 9}L0 ${tall - 1}L5 ${tall - 9}Z"/>`; // and down
    return `<circle class="${name}" cy="${y(cover)}" r="5"/>`;
  };
  const width = document.getElementById("spending").clientWidth; // 0 if the Industry page is hidden
  const place = (i) => ((i + 0.5) / rows.length) * width;
  const names = ringNames(rows.map(({ ticker, after }, i) => ({ ticker, x: place(i), end: Math.min(y(after), tall - 5), trouble: afterFall(ticker, fall).trouble })), tall);
  const ringName = ({ ticker, x, end, y: down, aside }) => (aside
    ? `<path class="to-name" d="M7 ${end}L${width - x + 6} ${down}"/><text x="${width - x + 9}" y="${down + 5}">${ticker}</text>`
    : `<path class="to-name" d="M0 ${end + 7}V${Math.max(end + 7, down - 6)}"/><text x="6" y="${down + 5}" text-anchor="end">${ticker}</text>`);
  const sticks = rows.map(({ ticker, metal, now, after }, i) => {
    const note = spendingNote(ticker, fall);
    const name = names.find((row) => row.ticker === ticker);
    return `<svg x="${(i + 0.5) * wide}%"><g class="stick" data-ticker="${ticker}" data-note="${note}" tabindex="0" role="img" aria-label="${note.replace("<small>", ". ").replace("</small>", "")}" style="--metal: ${tint(metal)}">
      <rect x="-9" width="18" height="${tall}"/><line y1="${y(now)}" y2="${y(after)}"/>${point("now", now)}${point("after", after)}${name ? ringName(name) : ""}</g></svg>`;
  });
  let from = 0;
  const groupNames = groups.map((name) => {
    const count = rows.filter((row) => group(row) === name).length;
    const words = `<text class="middle strong" x="${(from + count / 2) * wide}%" y="${tall + 20}">${capitalise(name)}</text>${from ? `<line class="zero" x1="${from * wide}%" x2="${from * wide}%" y2="${tall}"/>` : ""}`;
    from += count;
    return words;
  });
  const label = (cover) => `<text x="-8" y="${y(cover) + 5}" text-anchor="end">${cover < 0 ? "−" : ""}${Math.abs(cover)}x</text>`;
  document.getElementById("spending").style.height = `${tall + 26}px`;
  fill("spending", `<rect class="shade" y="${y(1)}" width="100%" height="${tall - y(1)}"/>${groupNames.join("")}<line class="edge" x2="100%" y1="${y(1)}" y2="${y(1)}"/>
    ${[3, 1, -1].map(label).join("")}<text x="8" y="${tall - 10}">Can't cover it</text>${sticks.join("")}`);
  fill("spending-after", fall === 0 ? "No price fall" : `Prices ${fall}% lower`);
}

// "Champion Iron, FY26: cash flow CAD 435.9m, mine spending CAD 395.4m. Cover 1.1x", then after the price fall
function spendingNote(ticker, fall) {
  const year = latestYear(ticker);
  const money = (metric) => amount({ value: get(ticker, metric, year), unit: currency(ticker) });
  const cover = (size) => `${spendingCover(ticker, size).toFixed(1).replace("-", "−")}x`;
  return `${COMPANIES[ticker]}, ${fy(year)}: cash flow ${money("operating_cash_flow")}, mine spending ${money("capex")}. Cover ${cover(0)}${fall ? `<small>If prices fall ${fall}%: ${cover(fall)}</small>` : ""}`;
}

// "Copper at a 50% margin: 1.17x at most. Its bad price is 9,272 USD per t, 31% below the last 12 months"
function safeNote(commodity, margin) {
  const { price_unit } = MARKETS.find((market) => market.commodity === commodity);
  const bad = PRICES.find((metal) => metal.commodity === commodity).bad_price;
  return `${capitalise(commodity)} at a ${margin}% margin: ${safeDebt(commodity, margin).toFixed(2)}x at most<small>Its bad price is ${bad.toLocaleString("en")} ${price_unit}, ${(badFall(commodity) * 100).toFixed(0)}% below the last 12 months</small>`;
}

const [LOW_MARGIN, HIGH_MARGIN] = [20, 80]; // the same as the slider
const safeHeight = () => plotHeight(330, 210);
const safeY = (debt) => (1 - debt / GUIDE) * safeHeight();

// The most debt each metal can carry at any margin, with the example client as a dot
function drawSafe(margin, debt) {
  const tall = safeHeight();
  const x = (percent) => ((percent - LOW_MARGIN) / (HIGH_MARGIN - LOW_MARGIN)) * 100;
  const margins = Array.from({ length: HIGH_MARGIN - LOW_MARGIN + 1 }, (_, i) => LOW_MARGIN + i);
  const curves = MARKETS.map(({ commodity }) => `<path data-metal="${commodity}" style="--metal: ${tint(commodity)}" d="M${margins.map((percent) => `${x(percent)} ${safeY(safeDebt(commodity, percent)).toFixed(1)}`).join("L")}"/>`);
  const dots = MARKETS.map(({ commodity }) => `<circle class="${debt <= safeDebt(commodity, margin) ? "fits" : ""}" data-metal="${commodity}" style="--metal: ${tint(commodity)}" cx="${x(margin)}%" cy="${safeY(safeDebt(commodity, margin))}" r="4.5"/>`);
  const ends = MARKETS.map(({ commodity }) => ({ commodity, y: safeY(safeDebt(commodity, HIGH_MARGIN)), words: capitalise(commodity), note: safeNote(commodity, margin) }));
  const level = (times) => `<line class="${times ? "zero" : "start"}" x2="100%" y1="${safeY(times)}" y2="${safeY(times)}"/><text x="-8" y="${safeY(times) + 5}" text-anchor="end">${times}x</text>`;
  const left = x(margin) > 45; // which side of its dot the client's name fits on
  document.getElementById("safe").style.height = `${tall + 26}px`;
  fill("safe", `${[0, 1, 2, 3].map(level).join("")}<line class="client-line" x1="${x(margin)}%" x2="${x(margin)}%" y2="${tall}"/>
    <svg width="100%" height="${tall}" viewBox="0 0 100 ${tall}" preserveAspectRatio="none">${curves.join("")}</svg>${dots.join("")}${sideNames(ends)}
    <circle class="client-dot" cx="${x(margin)}%" cy="${safeY(debt)}" r="8"/><text class="strong" x="${x(margin)}%" dx="${left ? -15 : 15}" y="${safeY(debt) + 5}" text-anchor="${left ? "end" : "start"}">Example client</text>
    ${[20, 40, 60, 80].map((percent) => `<text class="middle" x="${x(percent)}%" y="${tall + 20}">${percent}%</text>`).join("")}`);
  showMiners(pickedMetal()); // the new curves need fading again
  fill("safe-title", safeTitle(margin, debt, pickedMetal()));
  fill("safe-client", `${margin}% margin, ${debt.toFixed(1)}x debt`);
}

// The curve nearest to the mouse or finger, at the margin it is over
function describeSafe(event) {
  const name = event?.target.closest("[data-note]");
  if (name) return [name, name.dataset.note];
  if (!event || event.type === "focusin") return undefined;
  const chart = document.getElementById("safe");
  const box = chart.getBoundingClientRect();
  const margin = Math.round(LOW_MARGIN + ((event.clientX - box.left) / box.width) * (HIGH_MARGIN - LOW_MARGIN));
  if (margin < LOW_MARGIN || margin > HIGH_MARGIN) return undefined;
  const far = (commodity) => Math.abs(safeY(safeDebt(commodity, margin)) - (event.clientY - box.top));
  const metals = MARKETS.map((market) => market.commodity).filter((commodity) => pickedMetal() === "all" || commodity === pickedMetal());
  return [chart, safeNote(metals.reduce((a, b) => (far(b) < far(a) ? b : a)), margin)];
}

const futures = {}; // each metal's 10,000, once they have run. others has the same for each of WAYS
let future = "copper"; // the one in the big chart

// Runs every metal once, then again for each of WAYS, with a pause after each run so the page never freezes
function startFutures() {
  const metals = [...HISTORY].sort((a, b) => (b.commodity === future) - (a.commodity === future)); // the one in the big chart first
  const mainRun = (metal) => {
    const run = runFutures(metal.prices);
    const line = (times, month) => `${month} ${futureHeight(times).toFixed(1)}`;
    futures[metal.commodity] = { ...run, others: [], middle: [...run.lowest].sort((a, b) => a - b)[FUTURES / 2], hill: hill(run.lowest), paths: run.lines.map((times) => `<path d="M${times.map(line).join("L")}"/>`).join(""),
      lows: run.lines.map((times) => { const month = times.indexOf(Math.min(...times.slice(1)), 1); return `M${line(times[month], month)}h0`; }).join("") };
    showFutures();
  };
  const otherRun = (metal, way) => {
    const { others } = futures[metal.commodity];
    others.push({ lowest: runFutures(metal.prices, way).lowest }); // not the lines, they would take a lot of memory
    if (others.length === WAYS.length) showFutures();
  };
  const waiting = [...metals.map((metal) => () => mainRun(metal)), ...metals.flatMap((metal) => WAYS.map((way) => () => otherRun(metal, way)))];
  const next = () => {
    waiting.shift()();
    if (waiting.length) setTimeout(next, 20); // milliseconds, enough for the page to answer a tap or a slider
  };
  setTimeout(next);
}

// "Copper: 4,479 of 10,000 futures go over 3x...", for the hover note and screen readers
function futureNote(commodity, line) {
  const { lowest, middle } = futures[commodity];
  const count = lowest.filter((low) => low < line).length;
  return `${capitalise(commodity)}: ${count.toLocaleString("en")} of 10,000 futures go over ${GUIDE}x, because the average price falls more than ${oneDecimal((1 - line) * 100)}%<small>In the middle future, the lowest point is ${((1 - middle) * 100).toFixed(0)}% below the last 12 months</small>`;
}

// All six results, one under the other: "Keeping the past trend: 31%"
function waysNote(shares) {
  return shares ? `<small>${["As shown", ...WAYS.map((way) => way.words)].map((words, i) => `${words}: ${shares[i].toFixed(0)}%`).join("<br>")}</small>` : "<small>Working out the range</small>";
}

// Draws the big chart and the seven small hills again for the two sliders and the picked metal
function showFutures() {
  const [margin, debt] = ["margin", "client-debt"].map((id) => Number(document.getElementById(id).value));
  fill("margin-now", `${margin}%`);
  fill("client-debt-now", `${debt.toFixed(1)}x`);
  drawSafe(margin, debt);
  const line = clientLine(margin, debt);
  const cut = futureHeight(line);
  const allShares = (metal) => (metal.others.length < WAYS.length ? null : [metal, ...metal.others].map((run) => overLine(run, line))); // null while the others are still running

  for (const button of document.querySelectorAll("#future-metals button")) {
    const metal = futures[button.value];
    button.setAttribute("aria-pressed", button.value === future);
    if (!metal) continue; // still running
    const share = overLine(metal, line);
    const shares = allShares(metal);
    const shape = `M100 34${metal.hill.map((size, i) => `L${100 - i} ${34 - size * 32}`).join("")}L0 34Z`; // lowest prices on the left
    button.dataset.note = futureNote(button.value, line);
    button.innerHTML = `<span>${capitalise(button.value)}</span><svg viewBox="0 0 74 34" preserveAspectRatio="none" aria-hidden="true"><path d="${shape}"/><svg width="${100 - cut}" height="34"><path class="over" d="${shape}"/></svg></svg><b>${share.toFixed(0)}%</b><small>${shares ? rangeWords(shares) : "working out the range"}</small>`;
  }

  const metal = futures[future];
  if (!metal) return;
  const share = overLine(metal, line);
  const { price_unit } = MARKETS.find((market) => market.commodity === future);
  const level = metal.start * line;
  const shares = allShares(metal);
  const guide = (times, words) => `<line class="${times === 1 ? "start" : "zero"}" x2="100%" y1="${futureHeight(times)}%" y2="${futureHeight(times)}%"/><text x="-8" y="${futureHeight(times)}%" dy="5" text-anchor="end">${words}</text>`;
  const lines = `<svg width="66%" height="100%" viewBox="0 0 60 100" preserveAspectRatio="none"><g class="lines">${metal.paths}</g><path class="lows" d="${metal.lows}"/></svg>`;
  const side = `<svg x="69%" width="31%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none"><path class="hill" d="M0 0${metal.hill.map((size, i) => `L${size * 100} ${i}`).join("")}L0 100Z"/></svg>`;
  const chart = document.getElementById("future");
  chart.style.setProperty("--metal", tint(future));
  chart.dataset.note = futureNote(future, line) + waysNote(shares);
  chart.setAttribute("aria-label", chart.dataset.note.replace(/<small>|<br>/g, ". ").replaceAll("</small>", ""));
  fill("future", `<defs><clipPath id="under-line"><rect y="${cut}%" width="100%" height="${100 - cut}%"/></clipPath>
      <linearGradient id="fade" x2="0" y2="1"><stop stop-color="var(--page)"/><stop offset="1" stop-color="var(--page)" stop-opacity="0"/></linearGradient>
      <filter id="solid" x="-3%" y="-10%" width="106%" height="120%"><feFlood flood-color="var(--page)"/><feComposite in="SourceGraphic"/></filter></defs>
    <rect class="behind" y="${cut}%" width="100%" height="${100 - cut}%"/>
    ${lines}<rect width="66%" height="30%" fill="url(#fade)"/>${side}
    ${guide(1.5, "+50%")}${guide(1, "0%")}${guide(0.75, "−25%")}${guide(0.5, "−50%")}${guide(0.3, "−70%")}
    <g class="over" clip-path="url(#under-line)">${lines}${side}</g>
    <line class="start" x1="69%" x2="69%" y2="100%"/><line class="guide" x2="100%" y1="${cut}%" y2="${cut}%"/>
    <text class="middle" x="13.2%" y="100%" dy="20">Year 1</text><text class="middle" x="39.6%" y="100%" dy="20">3</text><text x="66%" y="100%" dy="20" text-anchor="end">5</text>
    <text x="100%" y="${futureHeight(1)}%" dy="-8" text-anchor="end">Last 12 months</text>
    <text class="guide-label" x="64%" y="${cut}%" dy="${cut > 60 ? -11 : 22}" text-anchor="end" filter="url(#solid)">Over ${GUIDE}x below ${level.toLocaleString("en", { maximumSignificantDigits: 4 })} ${price_unit.replace(" per ", "/")}</text>
    <text class="big" x="2%" y="96%">${share.toFixed(0)}%<tspan class="range" dx="10">${shares ? rangeWords(shares) : ""}</tspan></text>`);
  fill("future-title", futureTitle(future, share));
  fill("future-range", shares ? `${rangeWords(shares)} if I change how it's run` : "working out the range");

  const ran = Object.entries(futures).map(([commodity, row]) => ({ commodity, share: overLine(row, line) })).sort((a, b) => b.share - a.share);
  const about = pickedMetal() === "all" ? ran[0].commodity : pickedMetal();
  fill("future-metals-title", oftenTitle(ran, pickedMetal()));
  fill("future-metals-why", startNote(about, HISTORY.find((row) => row.commodity === about).prices));
}

// Who produces the picked metal, under More detail
function showOutput(commodity) {
  document.getElementById("one-metal").hidden = commodity === "all"; // the circles already compare all of them
  if (commodity === "all") return;
  const rows = output(commodity);
  fill("output-title", `${COMPANIES[rows[0].ticker]} produces the most ${commodity}`);
  fill("output-unit", `${rows[0].unit}, newest year. ${rows.length} of ${Object.keys(COMPANIES).length} companies report output`);
  fill("output", rows.map((row) => `<li style="--metal: ${tint(commodity)}">${nameOf(row.ticker, fy(row.year))}<b>${withCommas(row.value)}</b><div class="bar"><div style="width: ${(row.value / rows[0].value) * 100}%"></div></div></li>`).join(""));
}

// Every heading that depends on the picked metal but not on a slider
function showHeadings() {
  const commodity = pickedMetal();
  const strips = priceStrips(PRICES); // the highest first
  const years = Number(document.querySelector("#slump-years [aria-pressed=true]").value);
  fill("prices-title", priceTitle(strips.find((strip) => strip.commodity === commodity) ?? strips[0]));
  fill("closer-title", closerTitle(closerLook(BUILD_DATE), commodity));
  fill("loans-title", loanTitle(commodity));
  fill("slumps-title", slumpTitle(slumps(HISTORY, years), years, commodity));
  fill("falls-title", fallTitle(commodity));
  fill("costs-title", costTitle(commodity));
  fill("trends-title", trendTitle(commodity));
  fill("debt-title", debtTitle(ofMetal(debtLines(), commodity), commodity));
  fill("room-title", roomTitle(commodity));
  fill("cover-title", coverTitle(ofMetal(DEBT_DUE, commodity), commodity));
  fill("due-title", dueTitle(commodity));
  fill("margin-title", marginTitle(commodity));
}

function showCommodity(commodity) {
  for (const button of document.querySelectorAll("#commodities button")) button.setAttribute("aria-pressed", button.value === commodity);
  hideTip();
  showHeadings();
  showBubbles(commodity);
  showPrices(commodity);
  showMiners(commodity);
  drawCosts(commodity);
  drawTrends(commodity);
  showOutput(commodity);
  if (commodity !== "all") future = commodity;
  showFutures();
  for (const list of ["costs", "trends"]) shorten(document.querySelector(`[data-list=${list}]`), true);
  showFall(); // the new rows need their rings
}

const pickedMetal = () => document.querySelector("#commodities [aria-pressed=true]").value; // or "all"
const sliderFall = () => Number(document.getElementById("fall").value);

// Updates the heading, and puts a red ring on every miner in trouble at the slider's price fall
function showFall() {
  const fall = sliderFall();
  const page = document.getElementById("industry-page");
  page.style.setProperty("--fall", fall);
  fill("fall-now", `${fall}%`);
  fill("falls-mark", `Slider, ${fall}%`);
  fill("trouble-title", troubleTitle(fall));
  fill("bubbles-title", metalTitle(fall, pickedMetal()));
  fill("bubbles-missing", withoutCircle(fall));
  fill("spending-title", spendingTitle(fall, pickedMetal()));
  drawSpending();
  showMiners(pickedMetal()); // the new sticks need fading again
  const tickers = inTrouble(fall);
  for (const item of page.querySelectorAll("[data-ticker]")) item.classList.toggle("trouble", tickers.includes(item.dataset.ticker));
  showTickers(pickedMetal());
}

function showRanking() {
  const rows = ranking();
  fill("ranking", rows.map((row) => `<tr data-ticker="${row.ticker}"><td>${COMPANIES[row.ticker]}<small>${row.warning}</small></td><td class="number">${row.year}</td><td class="number">${row.value.toFixed(1)}%</td></tr>`).join(""));
}

function showPage(name) {
  document.body.dataset.page = name; // industry.css gives the Industry page its own colours and width
  for (const page of ["company", "industry"]) {
    document.getElementById(`${page}-page`).hidden = page !== name;
    document.getElementById(`show-${page}`).setAttribute("aria-pressed", page === name);
  }
  if (name === "industry") showFall(); // the tickers need to know how wide the page is
  hideTip();
}

// Opens one miner on the Company page
function openCompany(ticker) {
  const company = document.getElementById("company");
  company.value = ticker;
  showCompany(ticker);
  showPage("company");
  company.focus(); // the button that was pressed is now hidden
  window.scrollTo(0, 0);
}

// Every chart's hover, tap and Tab key notes
function startTips() {
  const row = (event) => event?.target.closest("li"); // the row under the mouse, if there is one
  const ready = (event) => { // words that were written when the chart was drawn
    const item = event?.target.closest("[data-note]");
    return item && [item, item.dataset.note];
  };
  for (const id of ["bubbles", "strips", "slumps", "future", "future-metals", "spending"]) addTips(id, ready);
  addTips("loans", describeLoan);
  addTips("safe", describeSafe);
  addTips("falls", (event) => row(event) && [row(event), fallNote(row(event).dataset.ticker, sliderFall())]);
  addTips("room", (event) => {
    const item = row(event);
    return item && [item, debtNote(item.dataset.ticker, Number(item.dataset.year), Number(item.dataset.ratio))];
  });
  addTips("costs", (event) => describePair(row(event) || undefined));
  for (const [id, note] of [["cover", coverNote], ["due", splitNote]]) {
    addTips(id, (event) => row(event) && [row(event), note(DEBT_DUE.find((miner) => miner.ticker === row(event).dataset.ticker))]);
  }
  addTips("closer", (event) => {
    const item = event?.target.closest("tr");
    const miner = DEBT_DUE.find((other) => other.ticker === item?.dataset.ticker);
    return miner && refinancedSince(miner) && [item, `${COMPANIES[miner.ticker]} since its ${dayName(miner.year_end)} year-end: ${miner.refinancing.text} (${dayName(miner.refinancing.date)})`];
  });
  addTips("debt", (event) => describeDebt(event && nearestDot(event, document.getElementById("debt"))));
  addTips("trends", (event) => describePair(event && nearestDot(event, event.target.closest("li"))));
  for (const id of ["debt", "trends"]) document.getElementById(id).addEventListener("keydown", moveAlong);
  document.addEventListener("click", (event) => { if (!event.target.closest(".tips")) hideTip(); }); // for phones
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hideTip(); });
}

function start() {
  document.getElementById("world").setAttribute("d", WORLD);
  const company = document.getElementById("company");
  const commodities = document.getElementById("commodities");
  fill("company", Object.keys(COMPANIES).map((ticker) => `<option value="${ticker}">${COMPANIES[ticker]}</option>`).join(""));
  fill("commodities", `<button value="all">All</button>` + MARKETS.map(({ commodity }) => `<button value="${commodity}"><i style="background: ${tint(commodity)}"></i>${capitalise(commodity)}</button>`).join(""));
  fill("commodities-note", `Our miners also produce ${withoutWorldFigures().join(", ")}. They have no button because we don't have world output and prices for them yet.`);
  fill("trouble-rule", `Debt over ${GUIDE}x EBITDA, or no EBITDA left`);
  company.addEventListener("change", () => showCompany(company.value));
  commodities.addEventListener("click", (event) => {
    const button = event.target.closest("button"); // nothing if the click landed between two buttons
    if (button) showCommodity(button.value);
  });
  document.getElementById("show-company").addEventListener("click", () => showPage("company"));
  document.getElementById("show-industry").addEventListener("click", () => showPage("industry"));
  for (const id of ["pins", "mines"]) {
    const box = document.getElementById(id);
    const light = (event) => highlight(event.target.closest("[data-mine]")?.dataset.mine); // the mine under the mouse, if there is one
    box.addEventListener("mouseover", light);
    box.addEventListener("click", light); // for phones, which have no mouse
    box.addEventListener("mouseleave", () => highlight());
  }
  startTips(); // before the clicks below, so a click that opens something also closes its note
  document.getElementById("bubbles").addEventListener("click", (event) => {
    const metal = event.target.closest("svg:not(.zoomed) [data-metal]"); // zooms in, the same as its button
    if (metal) showCommodity(metal.dataset.metal);
  });
  document.getElementById("slump-years").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    showSlumps(Number(button.value));
    showHeadings();
    showMiners(pickedMetal());
  });
  document.getElementById("fall").addEventListener("input", showFall);
  for (const id of ["margin", "client-debt"]) document.getElementById(id).addEventListener("input", showFutures);
  for (const slider of document.querySelectorAll("input[type=range]")) { // the dark part of each slider, up to its handle
    const colour = () => slider.style.setProperty("--done", `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);
    slider.addEventListener("input", colour);
    colour();
  }
  fill("future-metals", MARKETS.map(({ commodity }) => `<button value="${commodity}" style="--metal: ${tint(commodity)}">${capitalise(commodity)}</button>`).join(""));
  document.getElementById("future-metals").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    future = button.value;
    showFutures();
  });
  document.getElementById("closer").addEventListener("click", (event) => openCompany(event.target.closest("tr").dataset.ticker));
  document.querySelector("[href='#more-detail']").addEventListener("click", () => { document.getElementById("more-detail").open = true; });
  showCompany(company.value); // .value, because a browser can remember the last pick after a refresh
  drawBubbles();
  drawPrices();
  showSlumps(5);
  drawLoans();
  drawFalls();
  drawDebt();
  drawRoom();
  drawDebtDue();
  drawCloser();
  fill("spending-up-front", UP_FRONT.filter((row) => row.year === latestYear(row.ticker)).map(upFrontNote).join(" "));
  showCommodity("all");
  showRanking();
  for (const button of document.querySelectorAll(".more")) {
    shorten(button, true);
    button.addEventListener("click", () => shorten(button, !document.getElementById(button.dataset.list).classList.contains("short")));
  }
  for (const button of document.querySelectorAll(".reveal")) {
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") === "false";
      button.setAttribute("aria-expanded", open); // industry.css hides everything after a closed one
      button.textContent = open ? "Hide chart" : "Show chart";
    });
  }
  matchMedia(PHONE).addEventListener("change", () => { // a tablet turned on its side
    drawDebt();
    drawLoans();
    showCommodity(pickedMetal());
    for (const button of document.querySelectorAll(".more")) shorten(button, true);
  });
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === width) return; // on a phone, scrolling changes only the height
    width = window.innerWidth;
    showFall();
  });
  startFutures();
  const links = document.querySelectorAll(".jump a");
  const seen = new IntersectionObserver((groups) => { // underlines the link of the group near the top of the screen
    for (const group of groups.filter((entry) => entry.isIntersecting)) {
      for (const link of links) link.setAttribute("aria-current", link.hash === `#${group.target.id}`);
    }
  }, { rootMargin: "-10% 0px -80% 0px" });
  for (const group of document.querySelectorAll(".gp")) seen.observe(group);
}

if (typeof document !== "undefined") start(); // test.js loads this file without a page
