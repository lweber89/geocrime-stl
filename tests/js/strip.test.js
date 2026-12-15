const test = require("node:test");
const assert = require("node:assert/strict");
const STRIP = require("../../dashboard/strip.js");

const row = (date, t, extra = {}) => ({ date, t, violent: false, firearm: false, ...extra });
const rows = [
  row(20261001, "2026-10-03 12:00", { violent: true, firearm: true }),
  row(20261015, "2026-10-15 09:00", { violent: true }),
  row(20261020, "2026-10-20 22:00"),
  row(20261022, "2026-10-22 22:00", { firearm: true }),
  row(20260905, "2026-09-05 10:00"),
  row(20260906, "2026-09-06 10:00"),
];
const pct = (n, p) => (n === p ? "No change" : `${n > p ? "+" : "−"}${Math.round((100 * Math.abs(n - p)) / p)}%`);

test("city counts the whole period and the comparison months in one pass", () => {
  assert.deepEqual(STRIP.city(rows, 20261001, 20261031, new Set(["2026-09"])), { n: 4, violent: 2, firearm: 2, prior: 2 });
  assert.deepEqual(STRIP.city(rows, 20261001, 20261031, null), { n: 4, violent: 2, firearm: 2, prior: null }, "no comparison available");
  assert.deepEqual(STRIP.city([], 20261001, 20261031, new Set(["2026-09"])), { n: 0, violent: 0, firearm: 0, prior: 0 });
});

test("the tiles are citywide numbers: offenses, change, rate, violent share, firearm share", () => {
  const t = STRIP.tiles({ n: 4, violent: 2, firearm: 1, prior: 2, priorLabel: "Sep 2026", pop: 1000, pct });
  assert.deepEqual(t.map((x) => x.v), ["4", "+100%", "4", "50%", "25%"]);
  assert.match(t[0].l, /citywide/);
  assert.equal(t[1].l, "vs. Sep 2026 (2 offenses)");
  assert.match(t[3].t, /FBI/, "the violent tile explains the definition in a tooltip");
});

test("no population means no rate tile; no history or nothing earlier is said plainly", () => {
  const noPop = STRIP.tiles({ n: 4, violent: 2, firearm: 1, prior: 2, priorLabel: "Sep 2026", pop: 0, pct });
  assert.equal(noPop.length, 4);
  assert.equal(STRIP.tiles({ n: 4, violent: 0, firearm: 0, prior: null, priorLabel: "", pop: 0, pct })[1].v, "–");
  assert.match(STRIP.tiles({ n: 4, violent: 0, firearm: 0, prior: 0, priorLabel: "Sep 2026", pop: 0, pct })[1].l, /none reported/);
  const empty = STRIP.tiles({ n: 0, violent: 0, firearm: 0, prior: null, priorLabel: "", pop: 1000, pct });
  assert.equal(empty[3].v, "–", "no offenses: no share");
});

test("render draws one tile per entry, with the tooltip, and escapes text", () => {
  const el = { innerHTML: "" };
  STRIP.render(el, [{ v: "5", l: "a <b> & c" }, { v: "1%", l: "x", t: 'say "hi"' }]);
  assert.equal((el.innerHTML.match(/class="tile"/g) || []).length, 2);
  assert.ok(el.innerHTML.includes("a &lt;b&gt; &amp; c"));
  assert.ok(el.innerHTML.includes('title="say &quot;hi&quot;"'));
});
