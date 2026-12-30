// Checks the calculations in app.js. Run: node web/test.js
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");

const page = vm.createContext({});
for (const file of ["data.js", "app.js"]) vm.runInContext(fs.readFileSync(`${__dirname}/${file}`, "utf8"), page);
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
  run(`customerSplit("${ticker}")`); // fails if a main market has no location row
  for (const field of ["customers", "revenue_model", "headquarters", "leadership"]) assert.ok(run(`ABOUT.${ticker}.${field}`), `${ticker} ${field}`);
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
for (const commodity of run("COMMODITIES")) assert.ok(run(`output("${commodity}")`).length > 0, commodity);
assert.deepEqual(run("[...new Set(DATA.map((row) => row.ticker))].sort()"), run("Object.keys(COMPANIES).sort()"));

// Every name app.js fills in is on the page
const html = fs.readFileSync(`${__dirname}/index.html`, "utf8");
const names = [...fs.readFileSync(`${__dirname}/app.js`, "utf8").matchAll(/fill\("([^"]+)"/g)].map((match) => match[1]);
assert.ok(names.length > 20);
for (const name of names) assert.ok(html.includes(`id="${name}"`), `index.html has no id="${name}"`);

console.log("all web tests passed");
