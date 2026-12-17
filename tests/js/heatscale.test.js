const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../../dashboard/heatscale.js");

const LAT = 38.63;
const reach = (z) => { const r = H.radii(z, LAT); return r.radius + r.blur; };

test("the glow shrinks as you zoom out and grows as you zoom in, within a minimum and a maximum", () => {
  assert.equal(reach(8), 12, "far out: the minimum");
  assert.equal(Math.round(reach(20)), 70, "far in: the maximum");
  let prev = 0;
  for (let z = 9; z <= 19; z++) { const r = reach(z); assert.ok(r >= prev, `zoom ${z} is not smaller than zoom ${z - 1}`); prev = r; }
  assert.ok(reach(11) < reach(14) && reach(14) < reach(17), "it actually changes across the useful range");
});

test("radius plus blur is the reach, and both are positive", () => {
  for (const z of [10, 13, 16]) { const { radius, blur } = H.radii(z, LAT); assert.ok(radius > 0 && blur > 0); }
});

test("no points: the floor, not zero or NaN", () => {
  assert.equal(H.max([], 10, 8), 3);
});

test("one or two offenses never reach the top color on their own", () => {
  assert.equal(H.max([[100, 100]], 10, 8), 3);
  assert.equal(H.max([[100, 100], [101, 100]], 10, 8), 3);
});

test("a busy view needs a higher top level than a quiet one, so a busy view does not turn into one blob", () => {
  const quiet = Array.from({ length: 20 }, (_, i) => [(i % 5) * 40, Math.floor(i / 5) * 40]);
  const busy = [];
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) for (let k = 0; k < 3; k++) busy.push([i * 4, j * 4]);
  assert.ok(H.max(busy, 10, 8) > 5 * H.max(quiet, 10, 8));
});

test("the top level follows where the pile-ups are, not the number of points elsewhere", () => {
  // 5% of spots are hot, the rest are scattered singles: the top level reflects the hot spots
  const pts = [];
  for (let i = 0; i < 200; i++) pts.push([i * 500, 0]);                    // lonely singles, far apart
  for (let k = 0; k < 60; k++) pts.push([100000, 100000 + (k % 3)]);       // one stack of 60 close together
  const m = H.max(pts, 10, 8);
  assert.ok(m >= 3 && m <= 60 * 0.6 + 1e-9);
});

test("params bundles both", () => {
  const p = H.params(13, LAT, [[0, 0], [1, 1]]);
  assert.deepEqual(Object.keys(p).sort(), ["blur", "max", "radius"]);
  assert.equal(p.max, 3);
});
