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
assert.equal(run("slumpTitle(slumps(HISTORY, 5), 5)"), "Deep slumps hit 49% of 5-year iron ore loans and 45% of nickel loans");
const [first, second] = run("slumps(HISTORY, 3)");
assert.equal(run("slumpTitle(slumps(HISTORY, 3), 3)"), `Deep slumps hit ${first.share.toFixed(0)}% of 3-year ${first.commodity} loans and ${second.share.toFixed(0)}% of ${second.commodity} loans`);
assert.ok(run("slumps(HISTORY, 3)").every((metal, i, all) => metal.loans[0].line.length === 37 && (i === 0 || metal.share <= all[i - 1].share)));

// Five years of debt
const lines = run("debtLines()");
assert.equal(lines.length, 25);
assert.ok(lines.every((line) => line.years.length === 5));
const peaks = {};
for (const { ticker, years, over } of lines) {
  const peak = years.reduce((a, b) => (b.value > a.value ? b : a));
  if (over) peaks[ticker] = `${peak.value.toFixed(2)} in ${peak.year}`;
}
assert.deepEqual(peaks, { FM: "3.72 in 2024", MIN: "5.94 in 2025", MMI: "4.80 in 2023", NIC: "3.19 in 2025" }); // worked out separately
assert.equal(run("debtTitle(debtLines())"), "4 of 25 miners went over 3x in five years");
const blank = lines.flatMap(({ ticker, years }) => years.filter((row) => row.value === null).map((row) => `${ticker} ${row.year}`));
assert.deepEqual(blank, ["29M 2023", "GMD 2022", "GMD 2023", "MMI 2021", "MMI 2022"]);
for (const name of blank) {
  const [ticker, blankYear] = name.split(" ");
  assert.ok(run(`get("${ticker}", "ebitda", ${blankYear})`) <= 0, name); // the page says a gap means EBITDA was zero or negative
}
const hollow = run('debtLines().flatMap(({ ticker, years }) => years.filter(partOfYear).map((row) => `${ticker} ${row.year}`))');
assert.ok(["29M 2021", "NEM 2025", "SFR 2022"].every((name) => hollow.includes(name)) && !hollow.includes("SCCO 2021") && !hollow.includes("FM 2024")); // Southern Copper's warning is about something else

// Room before the limit. A fixed day, so these don't change each time data.js is made
const TODAY = "2027-01-01";
assert.match(run("BUILD_DATE"), /^\d{4}-\d{2}-\d{2}$/);
const limitRow = (ticker, date) => run(`[limitOn("${ticker}", "${date}")].map((row) => row && [row.limit, row.applies_from])`)[0];
assert.deepEqual(limitRow("29M", "2026-06-30"), [2, "2026-12-31"]); // waived until then, so the later one counts
assert.deepEqual(limitRow("29M", TODAY), [2, "2026-12-31"]);
assert.deepEqual(limitRow("NIC", "2026-03-31"), [2.5, ""]); // its old loans
assert.deepEqual(limitRow("NIC", TODAY), [3.5, "2026-04"]); // replaced them, even though it's higher
assert.deepEqual(limitRow("FM", TODAY), [3.5, "2027-07-01"]); // the limit now isn't published, and 4.75 has ended
assert.deepEqual(limitRow("CIA", TODAY), [3.5, "2027-07-01"]); // 4 applies now, but a lower one is coming. The first 3.5 was replaced
assert.equal(limitRow("BHP", TODAY), null);
assert.deepEqual(["2026-12-31", "2027-07-01", "2026-04"].map((date) => run(`startName("${date}")`)), ["31 December 2026", "July 2027", "April 2026"]);
const room = Object.fromEntries(run(`debtRoom("${TODAY}")`).map((row) => [row.ticker, row]));
assert.deepEqual(Object.values(room).map((row) => `${row.ticker} ${row.room.toFixed(0)}`), ["NIC 9", "FM 11", "CIA 55", "29M 59", "VALE 73", "EVN 99"]); // least room first
assert.deepEqual(Object.values(room).filter((row) => row.onTotal).map((row) => row.ticker), ["VALE"]);
assert.ok(Math.abs(room.VALE.ratio - 18879 / 15458) < 1e-9); // total debt / EBITDA
assert.ok(Math.abs(room.NIC.ratio / (1 - room.NIC.room / 100) - 3.5) < 1e-9); // if EBITDA falls by that much, the ratio is exactly at the limit
for (const file of ["index.html", "app.js"]) assert.ok(!/breach/i.test(fs.readFileSync(`${__dirname}/${file}`, "utf8")), file); // these are my estimates, not the lenders' tests

// Costs against price. Made-up rows first: only the same metal, year and unit can pair up
const costRow = (metric, value, unit, more) => ({ ticker: "BHP", commodity: "gold", year: 2025, year_end: "2025-06-30", metric, value, unit, cost_basis: "", note: "", ...more });
const paired = (...rows) => run(`costPairs(${JSON.stringify(rows)}, [])`).map((pair) => pair.room);
assert.deepEqual(paired(costRow("unit_cost", 60, "AUD per oz"), costRow("realised_price", 80, "AUD per oz")), [25]);
assert.deepEqual(paired(costRow("unit_cost", 60, "AUD per oz"), costRow("realised_price", 80, "USD per oz")), []);
assert.deepEqual(paired(costRow("unit_cost", 60, "AUD per oz"), costRow("realised_price", 80, "AUD per oz", { year: 2024 })), []);
assert.deepEqual(paired(costRow("unit_cost", 60, "AUD per oz"), costRow("realised_price", 80, "AUD per oz", { commodity: "silver" })), []);
assert.deepEqual(paired(costRow("unit_cost", -5, "USD per lb"), costRow("realised_price", 4, "USD per lb")), [225]); // by-product sales more than cover the cost
assert.deepEqual(paired(costRow("unit_cost", 5, "USD per lb"), costRow("realised_price", 4, "USD per lb")), [-25]);

assert.deepEqual(run("spread([10, 50, 90], 14)"), [10, 50, 90]); // already far enough apart
const moved = run("spread([10, 12, 13, 60], 14)");
assert.ok(moved.every((height, i) => i === 0 || height - moved[i - 1] > 13.9));

const newest = run("newestPairs()");
const recent = newest.filter((pair) => pair.year >= 2025);
assert.equal(recent.length, 23);
const roomOf = Object.fromEntries(recent.map((pair) => [pair.name, pair.room.toFixed(1)]));
const expectedRoom = { // worked out separately
  "NST gold": "45.2", "ABX gold": "53.2", "EVN gold": "71.5", "ABX copper": "32.2", "NEM copper": "40.4", "FM copper": "54.1",
  "CIA iron ore": "33.3", "KIO iron ore": "57.9", "VALE iron ore": "76.7", "S32 nickel": "17.2", "VALE nickel": "21.8",
};
for (const [name, value] of Object.entries(expectedRoom)) assert.equal(roomOf[name], value, name);
assert.deepEqual(run('PAIRS.filter((pair) => pair.name === "CIA iron ore")').map((pair) => `${pair.year} ${pair.room.toFixed(0)}`), ["2022 69", "2023 44", "2024 42", "2025 34", "2026 33"]);
assert.ok(recent.every((pair, i) => i === 0 || pair.room >= recent[i - 1].room)); // least room first
assert.deepEqual(newest.filter((pair) => pair.year < 2025).map((pair) => `${pair.name} ${pair.year}`).sort(), ["BHP energy coal 2023", "FMG iron ore 2023", "LUN nickel 2024", "MMI bauxite 2021", "S32 steelmaking coal 2024", "SFR copper 2023"]);
assert.deepEqual(newest.filter((pair) => pair.sold).map((pair) => pair.name).sort(), ["LUN nickel", "S32 nickel", "S32 steelmaking coal"]); // not BHP's coal, which sold other mines
assert.equal(run('costTitle("all")'), "Champion Iron's room fell from 69% to 33%");
assert.deepEqual(["gold", "aluminium"].map((metal) => run(`costTitle("${metal}")`)), ["Northern Star Resources has the least gold room, at 45%", "No room to compare for aluminium"]);
const costRows = run('costRows("all")');
assert.deepEqual(costRows.pairs.slice(0, 3).map((pair) => pair.name), ["CIA iron ore", "NEM zinc", "VALE nickel"]); // the miner in the heading, then least room first
assert.ok(costRows.pairs.every((pair, i) => i < 2 || pair.room >= costRows.pairs[i - 1].room));
assert.deepEqual(costRows.sold.map((pair) => pair.name), ["S32 nickel"]); // listed underneath
assert.equal(costRows.pairs.length + costRows.sold.length + costRows.older.length, run("newestPairs()").length); // nothing lost
assert.deepEqual(run('["NEM", "FMG", "NIC"].map((ticker) => mainRoom(ticker)?.newest.name ?? null)'), ["NEM gold", null, null]); // not Newmont's zinc. Fortescue's pairs are too old, and Nickel Industries has none

const words = Object.fromEntries(run("[...new Set(PAIRS.map((pair) => pair.cost_basis))].map((basis) => [basis, costWords(basis)])"));
assert.equal(words["AISC, net of by-product credits"], "full running cost, after by-product sales");
assert.equal(words["AISC, co-product"], "full running cost");
assert.equal(words["C1, no by-products"], "mine cost only");
assert.equal(words["net cash cost, net of by-product credits"], "mine cost only, after by-product sales");
assert.equal(words["C1, net or gross unclear"], "mine cost only, by-products unclear");
assert.equal(words["measure unclear, no by-products"], "unclear");
assert.ok(run("PAIRS").every((pair, _, all) => all.every((other) => other.name !== pair.name || other.cost_basis === pair.cost_basis))); // or a line would mix two kinds of cost
assert.deepEqual(run("costTrends().map((metal) => metal.commodity)"), ["gold", "copper", "iron ore", "nickel", "zinc", "silver", "steelmaking coal"]);

// When debt falls due. Made-up miners first: a blank or another currency is never counted, and never turned into zero
const owes = (oneYear, cash, undrawn, more) => ({
  ticker: "BHP", year_end: "2025-12-31", debt_due_1y: { value: oneYear, unit: "USD million", note: "PRINCIPAL ONLY." }, debt_due_1_to_5y: { value: 30, unit: "USD million" },
  debt_due_after_5y: { value: 50, unit: "USD million" }, cash: { value: cash, unit: "USD million" }, undrawn_facilities: { value: undrawn, unit: "USD million" }, refinancing: { date: "2025-12-31" }, ...more,
});
const covered = (...miners) => run(`debtCover(${JSON.stringify(miners)})`).map((row) => [row.cover, row.cashOnly, row.needsLoans]);
assert.deepEqual(covered(owes(20, 30, 10)), [[2, false, false]]);
assert.deepEqual(covered(owes(20, 30, 0)), [[1.5, false, false]]); // a published zero isn't a blank
assert.deepEqual(covered(owes(20, 30, null)), [[1.5, true, false]]);
assert.deepEqual(covered(owes(20, 30, 10, { undrawn_facilities: { value: 10, unit: "AUD million" } })), [[1.5, true, false]]);
assert.deepEqual(covered(owes(20, 10, 20), owes(20, 10, 0), owes(0, 10, 20)), [[0.5, false, true], [1.5, false, true]]); // least first, and nothing due is left out
const heading = (...miners) => run(`coverTitle(${JSON.stringify(miners)})`);
assert.equal(heading(owes(20, 30, 10)), "Every miner could cover the next year's debt with cash alone");
assert.equal(heading(owes(20, 10, 0), owes(20, 30, 0)), "1 of 2 miners couldn't cover the next year's debt"); // the loans wouldn't be enough, so it isn't counted twice
assert.equal(heading(owes(20, 10, 0), owes(20, 10, 20)), "1 of 2 miners couldn't cover the next year's debt, and 1 of 2 would need its undrawn bank loans");
assert.deepEqual(run(`debtSplit(${JSON.stringify([owes(20, 1, 1)])})`)[0].shares, [20, 30, 50]);
assert.deepEqual(run(`debtSplit(${JSON.stringify([owes(20, 1, 1, { debt_due_after_5y: { value: null, unit: "" } })])})`), []);

// Then the real ones, worked out separately
const cover = run("debtCover(DEBT_DUE)");
assert.equal(run("DEBT_DUE.length"), 25);
assert.equal(cover.length, 19);
assert.deepEqual(run("DEBT_DUE.filter((miner) => miner.debt_due_1y.value === 0).map((miner) => miner.ticker)").sort(), ["AEM", "KIO", "NEM", "RMS", "SCCO", "SFR"]);
assert.deepEqual(cover.slice(0, 5).map((row) => `${row.ticker} ${row.cover.toFixed(1)}${row.cashOnly ? " cash only" : ""}`), ["MMI 1.3", "NIC 1.6 cash only", "29M 2.2 cash only", "FM 2.6", "MIN 3.4"]);
assert.deepEqual(cover.filter((row) => row.needsLoans).map((row) => [row.ticker, row.debt_due_1y.value, row.cash.value]), [["FM", 785, 716]]);
assert.equal(run("coverTitle(DEBT_DUE)"), "Every miner could cover the next year's debt, but 1 of 25 would need its undrawn bank loans");
const splits = run("debtSplit(DEBT_DUE)");
assert.equal(splits.length, 21);
const splitOf = Object.fromEntries(splits.map((row) => [row.ticker, row.shares.map((share) => share.toFixed(0)).join(" / ")]));
assert.deepEqual([splitOf.MMI, splitOf.MIN, splitOf.CIA], ["77 / 23 / 0", "9 / 62 / 29", "8 / 31 / 61"]);
assert.ok(splits.every((row, i) => i === 0 || row.shares[0] <= splits[i - 1].shares[0])); // most due within a year first
assert.ok(run("DEBT_DUE").every((miner) => /^(INCLUDES INTEREST|PRINCIPAL ONLY)/.test(miner.debt_due_1y.note))); // or a row would get the wrong label
assert.deepEqual(run("DEBT_DUE.filter(refinancedSince).map((miner) => miner.ticker)"), ["29M", "AIS", "CIA", "EVN", "FM", "GMD", "MMI", "NIC"]);
assert.deepEqual(run("[1.26, 13.76, 2576.9].map(times)"), ["1.3x", "14x", "2,577x"]);

assert.equal(run('shortNote("Debt", "PRINCIPAL ONLY. Excludes leases.")'), "");
assert.equal(run('shortNote("Debt", "INCLUDES INTEREST. Notes 30 + other 409. Leaves out leases.")'), "<small>Debt: Notes 30 + other 409.</small>");
assert.equal(run('shortNote("Debt", "PRINCIPAL ONLY. Excludes leases and the swaps.")'), "<small>Debt: Excludes leases and the swaps.</small>"); // says more than the page does

// Who needs a closer look? Each side of every cut-off first
const levels = (name, ...cases) => cases.map((values) => run(`${name}(${values.map(String).join(", ")})`));
assert.deepEqual(levels("debtLevel", [3.01, 3.01], [3, 3], [1.51, 1.51], [1.5, 1.5], [0.4, 3.01], [-1, 3], [null, 9]), ["red", "amber", "amber", "clear", "amber", "clear", "grey"]);
assert.deepEqual(levels("roomLevel", [24.9], [25], [49.9], [50], [undefined]), ["red", "amber", "amber", "clear", "grey"]); // no limit is never clear
assert.deepEqual(levels("coverLevel", [1.49], [1.5], [2.49], [2.5], [undefined]), ["red", "amber", "amber", "clear", "clear"]); // nothing due is clear
assert.deepEqual(levels("fallLevel", [-1.2], [9.9], [10], [19.9], [20], [null]), ["red", "red", "amber", "amber", "clear", "clear"]); // below 0 is already over, and null is net cash
const result = (...names) => run(`verdict(${JSON.stringify(names)})`).words;
assert.deepEqual([result("red"), result("amber", "amber"), result("amber", "clear"), result("clear", "grey")], ["Closer look", "Closer look", "Watch", ""]);

// Then the real miners, worked out separately
const closer = run(`closerLook("${TODAY}")`);
assert.deepEqual(closer.map((row) => `${row.ticker} ${Object.values(row.levels).join(" ")}: ${row.words}`), [ // debt, room, cover, price fall to 3x
  "NIC red red amber red: Closer look", "FM red red clear red: Closer look", "MMI amber grey red amber: Closer look",
  "CIA amber clear clear amber: Closer look", "MIN amber grey clear amber: Closer look", "29M clear clear amber clear: Watch",
]);
assert.equal(run(`closerTitle(closerLook("${TODAY}"))`), "5 of 25 miners need a closer look");
assert.equal(run('closerTitle([{ ticker: "BHP", words: "Closer look" }, { ticker: "RIO", words: "Watch" }])'), "1 of 25 miners needs a closer look");

// What a price fall does. Champion by hand: EBITDA 499.324 - 20% of revenue 1769.731 = 145.378, and net debt 783.736 / 145.378 = 5.39
const champion = run('afterFall("CIA", 20)');
assert.ok(Math.abs(champion.left - 145.378) < 0.001 && Math.abs(champion.ratio - 5.391) < 0.001 && champion.trouble);
assert.ok(run('afterFall("NIC", 20)').left < 0 && run('afterFall("NIC", 20)').trouble); // no EBITDA left counts, even though the ratio is below 0
assert.equal(run('afterFall("KIO", 90)').trouble, false); // no EBITDA left, but it has net cash
assert.deepEqual([0, 10, 20, 30, 40].map((fall) => run(`inTrouble(${fall})`).length), [2, 2, 5, 8, 9]); // worked out separately
assert.deepEqual(run("inTrouble(20)").sort(), ["CIA", "FM", "MIN", "MMI", "NIC"]);
assert.deepEqual([0, 20].map((fall) => run(`troubleTitle(${fall})`)), ["If prices don't fall, 2 of 25 miners are in trouble", "If prices fall 20%, 5 of 25 miners are in trouble"]);
const falls = run("falls()");
assert.deepEqual(falls.slice(0, 8).map((row) => `${row.ticker} ${row.fall < 0 ? "over" : row.fall.toFixed(1)}`), ["FM over", "NIC over", "CIA 13.5", "MMI 16.4", "MIN 17.5", "29M 22.5", "VALE 29.7", "FCX 29.8"]);
assert.ok(falls.every((row) => run(`newestFigures("${row.ticker}")`).netDebt > 0) && run('fallToLine("BHP")') > 0 && run('fallToLine("NEM")') === null); // net cash is left out
for (const { ticker, fall } of falls.filter((row) => row.fall > 0)) assert.ok(Math.abs(run(`afterFall("${ticker}", ${fall})`).ratio - 3) < 1e-6, ticker); // exactly at the line
assert.ok(run("Object.keys(COMPANIES)").every((ticker) => { const { ebitda, netDebt, year } = run(`newestFigures("${ticker}")`); return Math.abs(netDebt / ebitda - run(`get("${ticker}", DEBT, ${year})`)) < 0.006; })); // the same ratio as the debt chart
assert.equal(run("fallTitle()"), "Champion Iron reaches 3x if prices fall 13.5%");
assert.equal(run('trendTitle("all")'), "Room grew for all 7 gold miners and shrank for all 3 iron ore miners");
assert.deepEqual(["copper", "aluminium"].map((metal) => run(`trendTitle("${metal}")`)), ["Room grew for 5 of 8 copper miners", "No room to compare for aluminium"]);

// The circles' heading, and the miners with no circle
assert.deepEqual([0, 20, 30].map((fall) => run(`metalTitle(${fall}, "all")`)), [
  "Nickel: 2 of its miners are in trouble", "Iron ore and nickel: 2 of the miners in each are in trouble", "Copper: 4 of its miners are in trouble"]);
assert.deepEqual([["copper", 20], ["zinc", 20]].map(([metal, fall]) => run(`metalTitle(${fall}, "${metal}")`)), ["Copper: 1 of its miners is in trouble", "Zinc: none of its miners are in trouble"]);
assert.deepEqual([10, 20].map((fall) => run(`withoutCircle(${fall})`)), ["", "Also in trouble: Metro Mining (bauxite, no world figures yet)"]);

// Tickers beside the circles: none covers a circle, a metal's name or another ticker, at every slider step, and letters up to twice the normal size
const overlap = (a, b) => Math.abs(a.x - b.x) < a.w + b.w - 0.01 && Math.abs(a.y - b.y) < a.h + b.h - 0.01;
for (const fall of [0, 10, 20, 30, 40]) {
  for (const size of [13, 20, 28]) {
    const { circles, names, spots } = run(`(() => {
      const metals = bubbles(MARKETS);
      const circles = metals.flatMap((metal) => metal.miners.map(({ ticker, x, y, r }) => ({ ticker, r, x: metal.x + x, y: metal.y + y + Math.min(22, metal.room), outside: afterFall(ticker, ${fall}).trouble && r < ${size} * 1.46 })));
      const names = metals.map((metal) => ({ x: metal.x, y: metal.y - metal.r + 24, w: metal.commodity.length * 7, h: 24 }));
      const [x, y] = [Math.min(...metals.map((metal) => metal.x - metal.r)), Math.min(...metals.map((metal) => metal.y - metal.r))];
      return { circles, names, spots: tickerSpots(circles, names, ${size}, { x, y, width: 739.7, height: 637.5 }) };
    })()`);
    const where = `at ${fall}%, size ${size}`;
    assert.equal(spots.length, circles.filter((circle) => circle.outside).length, where);
    for (const [i, spot] of spots.entries()) {
      assert.ok([...names, ...spots.slice(i + 1)].every((box) => !overlap(spot, box)), `${spot.ticker} covers a word ${where}`);
      assert.ok(circles.every((circle) => !overlap(spot, { x: circle.x, y: circle.y, w: circle.r * 0.7, h: circle.r * 0.7 })), `${spot.ticker} covers a circle ${where}`);
    }
  }
}

// Futures. Made-up prices first: if every month changes by the same %, taking out the average leaves a flat price
const steady = run("runFutures(Array.from({ length: 40 }, (_, i) => ({ price: 100 * 1.01 ** i })))");
const last = steady.lines[0][60]; // the newest price against the average of the last 12 months: 12 / (1 + 1/1.01 + ... + 1/1.01^11)
const expectedLast = 12 / Array.from({ length: 12 }, (_, i) => 1.01 ** -i).reduce((a, b) => a + b);
assert.ok(steady.lines.every((line) => Math.abs(line[60] - expectedLast) < 1e-9) && last > 1.05);
assert.ok(Math.abs(steady.lines[0][1] - (1 + (expectedLast - expectedLast / 1.01 ** 11) / 12)) < 1e-9); // month 1 drops the oldest real month and adds a new one
// The other ways to run it. Keeping a trend of 1% a month grows the 12-month average by 1.01 ** 60, whatever the block. Each line is 60 months
const upThenDown = [...Array(21).keys()].map((i) => 1.01 ** i).concat([...Array(20).keys()].map((i) => 1.01 ** (19 - i))).map((price) => ({ price })); // 20 changes of +1%, then 20 of -1%
const futureLine = (prices, way) => run(`runFutures(${JSON.stringify(prices)}, ${JSON.stringify(way)}).lines[0]`);
const growing = Array.from({ length: 40 }, (_, i) => ({ price: 1.01 ** i }));
for (const block of [1, 12, 24]) {
  const line = futureLine(growing, { block, trend: true });
  assert.ok(line.length === 61 && Math.abs(line[60] - 1.01 ** 60) < 1e-9);
}
const lastChange = (way) => { const line = futureLine(upThenDown, way); return line[60] / line[59]; };
for (const [way, change] of [[{ trend: true, to: 0.5 }, 1.01], [{ trend: true, from: 0.5 }, 1 / 1.01], [{ to: 0.5 }, 1], [{ from: 0.5 }, 1]]) assert.ok(Math.abs(lastChange(way) - change) < 1e-9); // each half takes out its own average
assert.deepEqual([[45, 30.4, 50.7], [0.2, 0, 0.4]].map((shares) => run(`rangeWords(${JSON.stringify(shares)})`)), ["30% to 51%", "Still 0%"]);
assert.equal(run("waysNote([45, 37, 51, 30.4, 49, 32])").match(/Keeping the past trend: \d+%/)[0], "Keeping the past trend: 30%");
assert.match(run("waysNote(null)"), /Working out the range/);
assert.equal(run("clientLine(50, 1.5)"), 0.75); // a 25% fall
const startsAt = (price) => run(`startNote("gold", ${JSON.stringify([...Array(11).fill(100), price].map((price) => ({ price })))})`);
assert.deepEqual([startsAt(50), startsAt(90), startsAt(120)], ["Gold starts 48% below its 12-month average", "", ""]); // 50 against an average of 95.8. 90 is only 9% below
assert.equal(run('startNote("silver", HISTORY.find((metal) => metal.commodity === "silver").prices)'), "Silver starts 31% below its 12-month average");
assert.equal(run("futureTitle('copper', 44.79)"), "10,000 futures: copper goes over 3x in about 45%");

// Then the real ones, within 2 points of numbers worked out separately
vm.runInContext("const RUNS = Object.fromEntries(HISTORY.map((metal) => [metal.commodity, runFutures(metal.prices)]))", page);
const expectedOver = { silver: 87, "iron ore": 58, nickel: 57, copper: 45, gold: 44, zinc: 40, aluminium: 39 };
for (const [metal, share] of Object.entries(expectedOver)) {
  const over = (margin, debt) => run(`overLine(RUNS["${metal}"], clientLine(${margin}, ${debt}))`);
  assert.ok(Math.abs(over(50, 1.5) - share) <= 2, `${metal} ${over(50, 1.5)}`);
  const debts = Array.from({ length: 21 }, (_, i) => over(50, 0.5 + i / 10)); // every step of both sliders
  const margins = Array.from({ length: 13 }, (_, i) => over(20 + i * 5, 1.5));
  assert.ok(debts.every((value, i) => i === 0 || value > debts[i - 1]), `${metal}: more debt must be worse`);
  assert.ok(margins.every((value, i) => i === 0 || value < margins[i - 1]), `${metal}: a higher margin must be better`);
}
assert.deepEqual(run('runFutures(HISTORY[0].prices).lowest.slice(0, 50)'), run("RUNS[HISTORY[0].commodity].lowest.slice(0, 50)")); // the same every time
assert.equal(run("RUNS.copper.lowest.length"), 10000);
// All six ways at a 50% margin and 1.5x debt, within 2 points of numbers worked out separately
const near = (found, expected, name) => found.forEach((share, i) => assert.ok(Math.abs(share - expected[i]) <= 2, `${name}: ${found}`));
const expectedRange = { gold: [15, 46], "iron ore": [55, 60], aluminium: [32, 41], nickel: [45, 60], zinc: [30, 40], silver: [80, 91] };
for (const metal of ["copper", ...Object.keys(expectedRange)]) {
  const shares = run(`[RUNS["${metal}"], ...WAYS.map((way) => runFutures(HISTORY.find((row) => row.commodity === "${metal}").prices, way))].map((future) => overLine(future, 0.75))`);
  if (metal === "copper") near(shares, [45, 36, 50, 31, 48, 32], metal);
  else near([Math.min(...shares), Math.max(...shares)], expectedRange[metal], metal);
}
assert.ok(run("hill(RUNS.copper.lowest)").every((size) => size >= 0 && size <= 1));

// Loans made at high prices. Made-up prices first: ten years at 100, one month at 200, then five years that start at `after`
const pricedLoan = (after) => run(`pricedLoans(${JSON.stringify([...Array(119).fill(100), 200, ...Array(60).fill(after)].map((price, i) => ({ month: `month ${i}`, price })))})`);
assert.equal(pricedLoan(150).length, 61); // the first month with 120 months behind it, counting itself, and every one after
assert.ok(Math.abs(pricedLoan(150)[0].ratio - 200 / (12100 / 120)) < 1e-9);
assert.deepEqual([81, 82].map((after) => pricedLoan(after)[0].slump), [true, false]); // the start is the 12-month average, 108.3, so a slump is 81.25 or less
assert.ok(pricedLoan(150).slice(1).every((row) => row.slump === null)); // five years aren't over yet
// Then the real ones, worked out separately
const counted = (metal, from, to) => run(`[countLoans("${metal}", ${from}, ${to})].map(({ hit, all }) => hit + " of " + all)`)[0];
assert.deepEqual([counted("all", 1.5, "Infinity"), counted("all", 1, 1.5), counted("all", 0, 1)], ["150 of 387", "125 of 597", "76 of 637"]);
assert.deepEqual(["gold", "copper", "silver", "iron ore", "aluminium", "nickel", "zinc"].map((metal) => counted(metal, 1.5, "Infinity")),
  ["18 of 90", "31 of 79", "28 of 85", "5 of 9", "19 of 28", "25 of 58", "24 of 38"]);
assert.deepEqual(run("Object.fromEntries(LOANS.map(({ commodity, months }) => [commodity, months[months.length - 1].ratio.toFixed(2)]))"),
  { gold: "1.80", copper: "1.57", "iron ore": "0.86", aluminium: "1.33", nickel: "0.95", zinc: "1.29", silver: "1.74" });
assert.equal(run('loanTitle("all")'), "39% of loans made at high prices met a deep slump, against 12% at low prices");

// Mine spending cover. Champion by hand: (435.931 - 20% of 1769.731) / 395.427 = 0.207
assert.ok(Math.abs(run('spendingCover("CIA", 20)') - 0.207) < 0.001);
const shortOf = (fall) => run(`Object.keys(COMPANIES).filter((ticker) => spendingCover(ticker, ${fall}) < 1)`);
assert.deepEqual([0, 10, 20, 30, 40].map((fall) => shortOf(fall).length), [2, 7, 14, 21, 25]);
assert.deepEqual(shortOf(0).sort(), ["29M", "ANTO"]);
assert.ok(run("Object.keys(COMPANIES)").every((ticker) => run(`["capex", "operating_cash_flow"].map((metric) => get("${ticker}", metric, latestYear("${ticker}")))`).every((value) => value > 0))); // nobody is missing a figure
assert.deepEqual([0, 20].map((fall) => run(`spendingTitle(${fall}, "all")`)), ["If prices don't fall, 2 of 25 miners can't cover their mine spending", "If prices fall 20%, 14 of 25 miners can't cover their mine spending"]);
assert.deepEqual(run("UP_FRONT.map(upFrontNote)"), ["First Quantum's cash includes US$1bn paid up front for future gold. Without it, its cover today is 0.95x, not 1.84x."]);
assert.ok(Math.abs(run('spendingCover("FM", 0)') - 2082 / 1134) < 1e-9); // its dot stays on the reported figure
// The tickers beside the red rings: below the ring, below the one before it if they would touch, and to the right if there's no space below
const named = run('ringNames([["AAA", 50, 100], ["BBB", 62, 102], ["CCC", 200, 195]].map(([ticker, x, end]) => ({ ticker, x, end, trouble: true })), 200)');
assert.deepEqual(named.map((name) => [name.y, name.aside === true]), [[113, false], [126, false], [195, true]]);

// How much debt is safe
const safeAt50 = Object.fromEntries(run("MARKETS.map((market) => [market.commodity, safeDebt(market.commodity, 50)])"));
for (const [metal, debt] of Object.entries({ aluminium: 1.78, zinc: 1.25, copper: 1.17, nickel: 0.64, gold: 0.11, "iron ore": 0.09, silver: 0 })) assert.ok(Math.abs(safeAt50[metal] - debt) < 0.0051, `${metal} ${safeAt50[metal]}`);
assert.equal(run('safeTitle(50, 1.5, "all")'), "At bad prices, the example client fits 1 of 7 metals");
assert.deepEqual(["copper", "aluminium"].map((metal) => run(`safeTitle(50, 1.5, "${metal}")`)), ["At a bad copper price, the example client owes 0.3x too much", "At a bad aluminium price, the example client has 0.3x of room"]);

// With a metal picked, every heading is about that metal or one of its miners, and about no other metal
const companyNames = run("COMPANIES");
const metalNames = run("MARKETS.map((market) => market.commodity)");
const headingsFor = (metal) => run(`[metalTitle(20, "${metal}"), priceTitle(priceStrips(PRICES).find((strip) => strip.commodity === "${metal}")), closerTitle(closerLook(BUILD_DATE), "${metal}"), loanTitle("${metal}"),
  slumpTitle(slumps(HISTORY, 5), 5, "${metal}"), fallTitle("${metal}"), costTitle("${metal}"), trendTitle("${metal}"), debtTitle(ofMetal(debtLines(), "${metal}"), "${metal}"), roomTitle("${metal}"),
  coverTitle(ofMetal(DEBT_DUE, "${metal}"), "${metal}"), dueTitle("${metal}"), marginTitle("${metal}"), spendingTitle(20, "${metal}"), safeTitle(50, 1.5, "${metal}"), oftenTitle(MARKETS.map(({ commodity }) => ({ commodity, share: 50 })), "${metal}")]`);
for (const metal of metalNames) {
  const own = run(`minersOf("${metal}")`);
  for (const words of headingsFor(metal)) {
    const miner = Object.keys(companyNames).find((ticker) => words.startsWith(companyNames[ticker])); // starts with, because "South32" and others can't be anywhere else
    assert.ok(miner ? own.includes(miner) : words.toLowerCase().includes(metal), `${metal}: ${words}`);
    assert.ok(metalNames.every((other) => other === metal || !words.toLowerCase().includes(other)), `${metal}: ${words}`);
    assert.ok(!/undefined|NaN|all miner/.test(words), words);
  }
}
assert.equal(run('oftenTitle([{ commodity: "silver", share: 87 }], "all")'), "Silver goes over 3x most often");

// Every metal drawn on the Industry page has a colour in industry.css
const styles = fs.readFileSync(`${__dirname}/industry.css`, "utf8");
const drawn = run("[...new Set([...MARKETS.map((market) => market.commodity), ...Object.keys(COMPANIES).map(mainMetal), ...PAIRS.map((pair) => pair.commodity)])].map(tint)");
for (const colour of drawn) assert.ok(styles.includes(`${colour.slice(4, -1)}: light-dark(`), colour);

// Every name app.js fills in is on the page
// A picked button keeps its own background under the mouse, or its name could disappear. Hover rules either skip it with :not, or use the same colour
for (const [, group, colour] of styles.matchAll(/^(\S+) button:hover \{ background: ([^;]+);/gm)) {
  const picked = styles.split("\n").find((line) => line.startsWith(`${group} [aria-pressed="true"] {`));
  assert.ok(picked?.includes(`background: ${colour};`), `${group} changes the picked button's background on hover`);
}
const html = fs.readFileSync(`${__dirname}/index.html`, "utf8");
const names = [...fs.readFileSync(`${__dirname}/app.js`, "utf8").matchAll(/fill\("([^"]+)"/g)].map((match) => match[1]);
assert.ok(names.length > 20);
for (const name of names) assert.ok(html.includes(`id="${name}"`), `index.html has no id="${name}"`);

console.log("all web tests passed");
