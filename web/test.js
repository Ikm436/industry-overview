// Checks the calculations in app.js. Run: node web/test.js
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");

const page = vm.createContext({});
for (const file of ["data.js", "prices.js", "d3-hierarchy.min.js", "app.js"]) vm.runInContext(fs.readFileSync(`${__dirname}/${file}`, "utf8"), page);
const run = (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, page));

assert.equal(run('summary("BHP")'), "Revenue rose 15% in FY26, and EBITDA margin rose from 51% to 56%");
assert.equal(run('summary("CIA")'), "Revenue rose 10% in FY26, and EBITDA margin fell from 29% to 28%");
assert.equal(run('summary("FMG")'), "Revenue rose 9% in FY26, and EBITDA margin stayed at 51%");
assert.equal(run('balance("BHP")'), "Net debt USD 8.7bn");
assert.equal(run('balance("NEM")'), "Net cash USD 2.1bn"); // more cash than debt
assert.equal(run('balance("CIA")'), "Net debt not published");
assert.equal(run('sells("LUN")'), "Copper, gold"); // not the zinc and nickel mines it sold
assert.equal(run('sells("S32")'), "Copper, alumina, aluminium, manganese, silver, lead, nickel");
assert.deepEqual(run('revenueSplit("SFR").parts.map((part) => part.share)'), [70, 15, 14, 0.5, 0.5]); // only a published split
assert.deepEqual(run('revenueSplit("CIA").parts'), [{ name: "iron ore", share: 100 }]); // nothing left over

assert.deepEqual(run('customerSplit("BHP")'), [
  { name: "China", share: 58.2 }, { name: "Japan", share: 9.9 }, { name: "India", share: 6.2 }, { name: "Other", share: 25.7 },
]);
assert.equal(run("ABOUT.BHP.headquarters"), "Melbourne, Australia");
assert.deepEqual(run('customerSplit("AEM")'), []); // not published
assert.deepEqual(run('customerSplit("MIN")').map((part) => part.share), [75.8, 19.6, 4.6]); // of all revenue, not only the sales it lists

assert.equal(run('place({ region: "Pilbara", country: "Australia" })'), "Pilbara, Australia");
assert.equal(run('place({ region: "Western Australia", country: "Australia" })'), "Western Australia");
assert.equal(run('place({ region: "", country: "Zambia" })'), "Zambia");

// Every company and commodity works, and every piece of a bar has a colour
for (const ticker of run("Object.keys(COMPANIES)")) {
  const customers = run(`customerSplit("${ticker}")`); // fails if a main market has no location row
  if (customers.length > 0) assert.ok(Math.abs(customers.reduce((total, part) => total + part.share, 0) - 100) < 0.2, `${ticker}: customer shares don't add up to 100`);
  for (const field of ["customers", "revenue_model", "headquarters", "leadership"]) assert.ok(run(`ABOUT["${ticker}"].${field}`), `${ticker} ${field}`);
  const { pins } = run(`mineMap("${ticker}")`);
  assert.ok(pins.length > 0, ticker);
  for (const [i, pin] of pins.entries()) {
    assert.ok(pin.x > 9 && pin.x < 431 && pin.y > 9 && pin.y < 227, `${ticker}: pin ${i + 1} is off the map`);
    for (const other of pins.slice(i + 1)) assert.ok(Math.hypot(pin.x - other.x, pin.y - other.y) > 18, `${ticker}: pin ${i + 1} is under another`);
  }
  const { parts } = run(`revenueSplit("${ticker}")`);
  assert.equal(Math.round(parts.reduce((total, part) => total + part.share, 0) * 10), 1000, ticker);
  for (const part of parts) assert.ok(run("COLOURS")[part.name], `${ticker}: no colour for ${part.name}`);
}
assert.deepEqual(run("withoutWorldFigures()"), ["alumina", "bauxite", "energy coal", "lead", "lithium", "manganese", "molybdenum", "steelmaking coal", "uranium"]);
for (const { commodity } of run("MARKETS")) { // each one has a button, so it needs a colour, some miners and a price row
  assert.ok(run("COLOURS")[commodity] && run(`output("${commodity}")`).length > 0, commodity);
  assert.ok(run("PRICES").some((metal) => metal.commodity === commodity), `no prices for ${commodity}`);
}
assert.deepEqual(run("[...new Set(DATA.map((row) => row.ticker))].sort()"), run("Object.keys(COMPANIES).sort()"));

// The circles. Round numbers first, so the sums can be checked by hand, then the real markets
const trial = '[{ commodity: "gold", output: 100000, value: 400 }, { commodity: "iron ore", output: 2600, value: 225 }]';
const [gold, iron] = run(`bubbles(${trial})`);
assert.deepEqual([gold.r, iron.r], [170, 127.5]); // the square roots are 20 and 15, times 8.5
const newmont = gold.miners.find((miner) => miner.ticker === "NEM");
assert.equal(newmont.share.toFixed(3), "5.889"); // 5,889 of 100,000
assert.equal((newmont.r ** 2 / gold.r ** 2).toFixed(5), "0.05889"); // it fills the same share of the big circle
assert.ok(gold.miners.every((miner) => miner.value !== null));
const apart = (circles) => circles.every((a, i) => circles.slice(i + 1).every((b) => Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r - 0.01));
assert.equal(run("MARKETS").length, 7);
assert.ok(run("MARKETS").every((metal) => metal.value > 0)); // a blank would have no circle
for (const markets of [trial, "MARKETS"]) {
  const metals = run(`bubbles(${markets})`);
  assert.ok(apart(metals), "big circles overlap");
  for (const metal of metals) {
    assert.ok(apart(metal.miners), `${metal.commodity}: miners overlap`);
    assert.ok(metal.room >= 0, metal.commodity);
    for (const miner of metal.miners) assert.ok(Math.hypot(miner.x, miner.y + metal.room) + miner.r <= metal.r, `${metal.commodity}: ${miner.ticker} is outside its circle`); // even moved all the way down
  }
}
assert.equal(run('output("silver")').find((row) => row.ticker === "AIS").year, 2026); // its years are out of order in the research

// The price strips. Round numbers first again
const prices = (...list) => JSON.stringify(list.map((price, i) => ({ month: `2026-0${i + 1}`, price })));
const metals = `[{ commodity: "zinc", mid_cycle: 100, mid_cycle_source: "Fitch Dec 2026", bad_price: 80, prices: ${prices(50, 200, 120)} },
  { commodity: "silver", mid_cycle: 20, mid_cycle_source: "ten-year average", bad_price: 20, prices: ${prices(10, 20, 30)} }]`;
const [silver, zinc] = run(`priceStrips(${metals})`); // 30 is 1.5x silver's 20, so it goes above zinc's 1.2x
assert.deepEqual([silver.commodity, silver.now, zinc.now, zinc.bad], ["silver", 1.5, 1.2, 0.8]);
assert.deepEqual(zinc.times, [0.5, 2, 1.2]);
assert.deepEqual(run(`priceStrips(${metals}).map(priceTitle)`), ["Silver is 1.5x its ten-year average", "Zinc is 1.2x its mid-cycle price"]);
const [half, normal, double] = run(`[0.5, 1, 2].map(priceScale(priceStrips(${metals})))`);
assert.ok(Math.abs(normal - half - (double - normal)) < 1e-9); // halving and doubling are the same distance from normal

const november = {};
for (const metal of run("PRICES")) {
  assert.equal(metal.prices.length, 120, metal.commodity);
  const number = (row) => Number(row.month.slice(0, 4)) * 12 + Number(row.month.slice(5)); // counts months, so a gap shows up
  for (const [i, row] of metal.prices.entries()) assert.ok(row.price > 0 && number(row) === number(metal.prices[0]) + i, `${metal.commodity} ${row.month}`);
  const market = run("MARKETS").find((row) => row.commodity === metal.commodity);
  const same = metal.prices.find((row) => row.month === market.price_month).price;
  assert.ok(Math.abs(same / market.price - 1) < 0.02, `${metal.commodity}: the circles and the strips use different prices`); // 2%, because the World Bank revises old prices a little
  november[metal.commodity] = (metal.prices.find((row) => row.month === "2026-11").price / metal.mid_cycle).toFixed(2);
}
assert.deepEqual(november, { gold: "1.66", copper: "1.31", "iron ore": "1.21", aluminium: "1.19", nickel: "1.04", zinc: "1.49", silver: "1.74" }); // worked out separately. Change these when price_levels.csv changes
const strips = run("priceStrips(PRICES)");
assert.equal(strips.length, run("MARKETS").length);
for (const place of run("priceStrips(PRICES).flatMap((strip) => [...strip.times, strip.bad, 1, 2]).map(priceScale(priceStrips(PRICES)))")) assert.ok(place > 0 && place < 100); // nothing falls off the chart

// Deep slumps. One loan from made-up prices: a year at 100, then the two years after it
const year = (...halves) => halves.flatMap((price) => Array(6).fill(price)); // two half-years
const loan = (...prices) => run(`loans(${JSON.stringify(prices.map((price, i) => ({ month: `month ${i}`, price })))}, 2)`);
const [only, ...others] = loan(...year(100, 100), ...year(70, 70), ...year(120, 120));
assert.equal(others.length, 0); // 12 months before and 24 after leaves room for one start
assert.deepEqual([only.from, only.line.length, only.line[0], only.line[12], only.line[24], only.lowest], ["month 11", 25, 1, 0.7, 1.2, 0.7]);
assert.equal(loan(...year(100, 100), ...year(75, 75), ...year(100, 100))[0].lowest, run("SLUMP")); // exactly 25% down counts
const split = loan(...year(100, 100), ...year(100, 60), ...year(60, 100))[0]; // a bad 12 months, but split across two years
assert.deepEqual([split.line[18], split.lowest], [0.6, 0.8]); // neither year averages 25% down, so it isn't a deep slump
assert.equal(loan(...year(100, 100), ...year(100, 100), ...year(100)).length, 0); // not enough months after

for (const metal of run("HISTORY")) {
  assert.equal(metal.prices[0].month, metal.commodity === "iron ore" ? "2008-12" : "1990-01");
  for (const [i, row] of metal.prices.entries()) {
    const [first, now] = [metal.prices[0], row].map(({ month }) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)));
    assert.ok(row.price > 0 && now === first + i, `${metal.commodity} ${row.month}`);
  }
  assert.deepEqual(metal.prices.slice(-120), run("PRICES").find((row) => row.commodity === metal.commodity).prices); // the strips and the slumps agree
}
const expected = { "iron ore": 49, nickel: 45, copper: 32, zinc: 23, aluminium: 17, gold: 15, silver: 12 }; // worked out separately, for 5 years
const five = run("slumps(HISTORY, 5)");
assert.deepEqual(five.map((metal) => metal.commodity), Object.keys(expected)); // highest first
for (const metal of five) {
  assert.ok(Math.abs(metal.share - expected[metal.commodity]) <= 2, `${metal.commodity}: ${metal.share}%`);
  assert.equal(metal.fullHistory, metal.commodity !== "iron ore");
}
assert.equal(run("slumpTitle(slumps(HISTORY, 5))"), "Deep slumps hit 45% of nickel loans"); // iron ore is higher, but its history is shorter
assert.ok(run("slumps(HISTORY, 3)").every((metal, i, all) => metal.loans[0].line.length === 37 && (i === 0 || metal.share <= all[i - 1].share)));

// Every name app.js fills in is on the page
const html = fs.readFileSync(`${__dirname}/index.html`, "utf8");
const names = [...fs.readFileSync(`${__dirname}/app.js`, "utf8").matchAll(/fill\("([^"]+)"/g)].map((match) => match[1]);
assert.ok(names.length > 20);
for (const name of names) assert.ok(html.includes(`id="${name}"`), `index.html has no id="${name}"`);

console.log("all web tests passed");
