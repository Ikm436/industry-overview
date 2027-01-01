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

// One loan for every month that has 12 months of prices before it and enough years after it
function loans(prices, years) {
  const average = (end) => prices.slice(end - 11, end + 1).reduce((sum, row) => sum + row.price, 0) / 12; // the 12 months up to this one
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

function slumpTitle(metals) {
  const top = metals.find((metal) => metal.fullHistory);
  return `Deep slumps hit ${top.share.toFixed(0)}% of ${top.commodity} loans`;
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

const ZOOMED = 300; // a picked metal is drawn as if its radius was 300, whatever its real size
const marketSize = (metal) => `US$${metal.value.toFixed(0)}bn`;
const marketSum = (metal) => `${capitalise(metal.commodity)}: ${metal.output.toLocaleString("en")} ${metal.output_unit} a year × ${metal.price.toLocaleString("en")} ${metal.price_unit} = ${marketSize(metal)}`;
const worldShare = (miner) => (miner.share < 0.1 ? "under 0.1%" : `${miner.share.toFixed(1)}%`);

// Draws every circle once. After that, picking a metal only moves the view
function drawBubbles() {
  fill("bubbles", bubbles(MARKETS).map((metal) => {
    const miners = metal.miners.map((miner) => {
      const zoomed = (miner.r / metal.r) * ZOOMED; // its radius once its metal is picked. Names go where they fit
      let label = "";
      if (zoomed > 19) label += `<text class="${zoomed > 26 ? "raised" : ""} ${miner.r > 19 ? "" : "late"}" x="${miner.x}" y="${miner.y}">${miner.ticker}</text>`;
      if (zoomed > 26) label += `<text class="share late" x="${miner.x}" y="${miner.y}">${worldShare(miner)}</text>`;
      return `<g class="miner" data-note="${COMPANIES[miner.ticker]}: ${worldShare(miner)} of the world's ${metal.commodity}, ${fy(miner.year)}"><circle cx="${miner.x}" cy="${miner.y}" r="${miner.r}"/>${label}</g>`;
    }).join("");
    return `<g class="metal" data-metal="${metal.commodity}" data-note="${marketSum(metal)}" transform="translate(${metal.x} ${metal.y})" style="--metal: ${COLOURS[metal.commodity]}; --number: ${numberColour(metal.commodity)}; --room: ${metal.room}px">
      <circle r="${metal.r}"/><text class="name" y="${-metal.r}">${capitalise(metal.commodity)}</text><text class="money" y="${-metal.r}">${marketSize(metal)}</text><g class="miners">${miners}</g></g>`;
  }).join(""));
}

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
    if (done < 1) frame = requestAnimationFrame(step);
  };
  cancelAnimationFrame(frame); // in case it is still moving to the last pick
  step(start);
}

// The view, headline and note for one metal, or for all of them
function showBubbles(commodity) {
  const metals = bubbles(MARKETS);
  const picked = metals.find((metal) => metal.commodity === commodity); // nothing for "all"
  const seen = picked ? [picked] : metals;
  const [x, y] = [Math.min(...seen.map((metal) => metal.x - metal.r)), Math.min(...seen.map((metal) => metal.y - metal.r))];
  const [right, bottom] = [Math.max(...seen.map((metal) => metal.x + metal.r)), Math.max(...seen.map((metal) => metal.y + metal.r))];
  moveCamera({ x, y, width: right - x, height: bottom - y, label: picked ? picked.r / ZOOMED : 1, detail: picked ? 1 : 0 });

  let title = `${capitalise(metals[0].commodity)} is the biggest metal market, at ${marketSize(metals[0])} a year`;
  let note = "Small circles are our miners' share of world output. The grey space is everyone else. Pick a metal to zoom in.";
  if (picked) {
    const [biggest] = picked.miners;
    title = `${COMPANIES[biggest.ticker]} leads our ${commodity} miners, at ${worldShare(biggest)} of the world's`;
    note = `${marketSum(picked)}. The grey space is everyone else.`;
  }
  fill("bubbles-title", title);
  fill("bubbles-month", `World output × ${monthName(MARKETS[0].price_month)} price`);
  fill("bubbles-note", note);
  document.getElementById("copper-note").hidden = picked !== undefined && commodity !== "copper";

  const svg = document.getElementById("bubbles");
  svg.dataset.note = note; // what to go back to when the mouse leaves a circle
  svg.setAttribute("aria-label", seen.map((metal) => `${capitalise(metal.commodity)} ${marketSize(metal)}`).join(", "));
  svg.classList.toggle("zoomed", picked !== undefined);
  for (const metal of svg.querySelectorAll(".metal")) metal.classList.toggle("away", picked !== undefined && metal.dataset.metal !== commodity);
}

const ROW = 52; // the height of one metal's row
const TOP = 28; // room above the rows for "Mid-cycle" and "2x"

// "Gold: 3,821 USD per oz. Mid-cycle 2,300, bad price 2,300"
function priceNote(strip) {
  const { price_unit } = MARKETS.find((market) => market.commodity === strip.commodity);
  const number = (price) => price.toLocaleString("en");
  return `${capitalise(strip.commodity)}: ${number(strip.newest.price)} ${price_unit}. ${usesAverage(strip) ? "10-year average" : "Mid-cycle"} ${number(strip.mid_cycle)}, bad price ${number(strip.bad_price)}`;
}

// Draws one row per metal, once. Going across is in %, so the chart fits any screen. Going down is in pixels
function drawPrices() {
  const strips = priceStrips(PRICES);
  const scale = priceScale(strips);
  const line = (name, times, top, bottom) => `<line class="${name}" x1="${scale(times)}%" x2="${scale(times)}%" y1="${top}" y2="${bottom}"/>`;
  const inOrder = MARKETS.map((market) => strips.find((strip) => strip.commodity === market.commodity)); // the same order as the buttons
  const rows = inOrder.map((strip, i) => {
    const y = TOP + i * ROW; // the top of this row
    const average = usesAverage(strip) ? `<text class="small" x="-112" y="${y + 42}">10-year average</text>` : "";
    return `<g class="strip" data-strip="${strip.commodity}" data-note="${priceNote(strip)}" tabindex="0" role="img" aria-label="${priceNote(strip)}" style="stroke: ${COLOURS[strip.commodity]}">
      <rect class="behind" x="-120" y="${y}" width="100%" height="${ROW}"/>
      <text x="-112" y="${y + (average ? 25 : 34)}">${capitalise(strip.commodity)}</text>${average}
      ${strip.times.map((times) => line("month", times, y + 17, y + 41)).join("")}
      ${line("newest", strip.now, y + 12, y + 46)}
      <svg x="${scale(strip.bad)}%" y="${y + 14}"><path class="bad" d="M-6 -9H6L0 0Z"/></svg></g>`;
  });
  const bottom = TOP + strips.length * ROW;
  const guide = (name, times, label) => line(name, times, TOP - 6, bottom) + `<text class="small middle" x="${scale(times)}%" y="14">${label}</text>`;
  document.getElementById("strips").setAttribute("height", bottom);
  fill("strips", rows.join("") + guide("normal", 1, "Mid-cycle") + guide("double", 2, "2x"));
  fill("prices-title", priceTitle(strips[0])); // strips runs from the highest, so this is the top one
  fill("prices-months", `To ${monthName(strips[0].newest.month)}`);
}

// Highlights the picked metal's row and fades the others. "All" leaves them all as they are
function showPrices(commodity) {
  const svg = document.getElementById("strips");
  const picked = svg.querySelector(`[data-strip="${commodity}"]`);
  for (const strip of svg.querySelectorAll(".strip")) {
    strip.classList.toggle("picked", strip === picked);
    strip.classList.toggle("dim", picked !== null && strip !== picked);
  }
  svg.dataset.note = picked ? picked.dataset.note : "Point at a row, or tap it, to see its prices."; // what to go back to when the mouse leaves a row
  fill("prices-note", svg.dataset.note);
}

// Draws one small chart per metal. Each is 1 wide per month and 100 tall, then stretched to fit the page
function showSlumps(years) {
  for (const button of document.querySelectorAll("#slump-years button")) button.setAttribute("aria-pressed", button.value === String(years));
  const metals = slumps(HISTORY, years);
  const scale = logScale(metals.flatMap((metal) => metal.loans.flatMap((loan) => [Math.min(...loan.line), Math.max(...loan.line)]))); // one scale for every chart
  const height = (times) => (100 - scale(times)).toFixed(1); // 0 is the top
  const draw = (name, loan) => `<path class="${name}" d="M${loan.line.map((times, month) => `${month} ${height(times)}`).join("L")}"/>`;
  const across = (name, times) => `<path class="${name}" d="M0 ${height(times)}H${years * 12}"/>`;

  fill("slumps-title", slumpTitle(metals));
  fill("slumps-note", `Each line is a loan that could have started in a past month. It follows the metal's real average price for the next ${years} years.`);
  fill("slumps", metals.map((metal) => {
    const safe = metal.loans.filter((loan) => loan.lowest > SLUMP);
    const hit = metal.loans.filter((loan) => loan.lowest <= SLUMP);
    const share = `${metal.share.toFixed(0)}%`;
    const since = metal.fullHistory ? "" : `<small>since ${metal.loans[0].from.slice(0, 4)}</small>`;
    const label = `${capitalise(metal.commodity)}: ${share} of loans hit a deep slump. The worst started in ${monthName(metal.worst.from)}, and its lowest year was ${((1 - metal.worst.lowest) * 100).toFixed(0)}% below the start`;
    return `<li><h3>${capitalise(metal.commodity)} ${share} ${since}</h3>
      <svg viewBox="0 0 ${years * 12} 100" preserveAspectRatio="none" role="img" aria-label="${label}" style="--metal: ${COLOURS[metal.commodity]}">
      ${safe.map((loan) => draw("safe", loan)).join("")}${hit.map((loan) => draw("hit", loan)).join("")}${across("start", 1)}${across("limit", SLUMP)}${draw("worst", metal.worst)}</svg>
      <p><span>Start</span><span>${years} years</span></p></li>`;
  }).join(""));
}

function showCommodity(commodity) {
  for (const button of document.querySelectorAll("#commodities button")) button.setAttribute("aria-pressed", button.value === commodity);
  showBubbles(commodity);
  showPrices(commodity);
  const bar = (name, note, value, width, colour) => `<li><span>${name} <small>${note}</small></span>${value}<div style="width: ${width * 100}%; background: ${colour}"></div></li>`;
  if (commodity === "all") { // tonnes and ounces can't share a chart, so compare the markets in dollars instead
    fill("commodity-name", "All metals");
    fill("commodity-headline", `${MARKETS.length} metals with world figures`);
    fill("output-title", "World market, US$ billion a year");
    fill("output", MARKETS.map((metal) => bar(capitalise(metal.commodity), "", withCommas(metal.value), metal.value / MARKETS[0].value, COLOURS[metal.commodity])).join(""));
    return;
  }
  const rows = output(commodity);
  const colour = COLOURS[commodity];
  fill("commodity-name", capitalise(commodity));
  fill("commodity-headline", `${rows.length} of ${Object.keys(COMPANIES).length} companies report output`);
  fill("output-title", `Output by company, ${rows[0].unit}, newest year`);
  fill("output", rows.map((row) => bar(COMPANIES[row.ticker], fy(row.year), withCommas(row.value), row.value / rows[0].value, colour)).join(""));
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
  document.getElementById("world").setAttribute("d", WORLD);
  const company = document.getElementById("company");
  const commodities = document.getElementById("commodities");
  fill("company", Object.keys(COMPANIES).map((ticker) => `<option value="${ticker}">${COMPANIES[ticker]}</option>`).join(""));
  fill("commodities", `<button value="all">All</button>` + MARKETS.map(({ commodity }) => `<button value="${commodity}"><i style="background: ${COLOURS[commodity]}"></i>${capitalise(commodity)}</button>`).join(""));
  fill("commodities-note", `Our miners also produce ${withoutWorldFigures().join(", ")}. They aren't shown here because we don't have world output and prices for them yet.`);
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
  const circles = document.getElementById("bubbles");
  const describe = (event) => fill("bubbles-note", event.target.closest("[data-note]").dataset.note); // the circle under the mouse, or the usual note
  circles.addEventListener("mouseover", describe);
  circles.addEventListener("mouseleave", () => fill("bubbles-note", circles.dataset.note));
  circles.addEventListener("click", (event) => {
    const metal = event.target.closest("svg:not(.zoomed) [data-metal]"); // zooms in, the same as its button
    if (metal) showCommodity(metal.dataset.metal);
    else describe(event); // already zoomed in: says who it is, for phones, which have no mouse
  });
  const strips = document.getElementById("strips");
  for (const action of ["mouseover", "focusin", "click"]) { // mouse, keyboard and phone
    strips.addEventListener(action, (event) => fill("prices-note", event.target.closest("[data-note]").dataset.note));
  }
  for (const action of ["mouseleave", "focusout"]) strips.addEventListener(action, () => fill("prices-note", strips.dataset.note));
  document.getElementById("slump-years").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button) showSlumps(Number(button.value));
  });
  showCompany(company.value); // .value, because a browser can remember the last pick after a refresh
  drawBubbles();
  drawPrices();
  showSlumps(5);
  showCommodity("all");
  showRanking();
}

if (typeof document !== "undefined") start(); // test.js loads this file without a page
