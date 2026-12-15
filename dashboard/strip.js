/* strip.js: the row of citywide numbers at the top of the map and Charts pages, with no page code so it can be tested on
 * its own (node --test tests/js/strip.test.js).
 *
 * The strip is a steady baseline: it answers "how is the whole city doing in this period?" and does not move when the
 * visitor changes Where or What (only the period, in When, changes it). The numbers that depend on the view live in the
 * map's Summary and in the Charts page's "this view" line, where changing content is expected.
 *
 *   STRIP.city(records, from, to, priorMonths)  one pass over the rows: { n, violent, firearm, prior }
 *   STRIP.tiles({ n, violent, firearm, prior, priorLabel, pop, pct })   the tiles: [{ v, l, t }] (value, label, tooltip)
 *   STRIP.render(el, tiles)                     draws them into an element
 */
(() => {
  "use strict";

  // `records` have `date` (compared with from/to) and `t` ("YYYY-MM-DD ..."); `priorMonths` is a Set of "YYYY-MM" or null
  function city(records, from, to, priorMonths) {
    let n = 0, violent = 0, firearm = 0, prior = priorMonths ? 0 : null;
    for (const a of records) {
      if (a.date >= from && a.date <= to) { n++; if (a.violent) violent++; if (a.firearm) firearm++; }
      if (priorMonths && priorMonths.has(a.t.slice(0, 7))) prior++;
    }
    return { n, violent, firearm, prior };
  }

  function tiles({ n, violent, firearm, prior, priorLabel, pop, pct }) {
    const share = (x) => (n ? Math.round((100 * x) / n) + "%" : "–");
    const change = prior == null ? { v: "–", l: "change vs. the previous period (not enough history)" }
      : !prior ? { v: "–", l: `change vs. ${priorLabel} (none reported then)` }
      : { v: pct(n, prior), l: `vs. ${priorLabel} (${prior.toLocaleString()} offenses)` };
    return [
      { v: n.toLocaleString(), l: "offenses citywide" },
      change,
      pop ? { v: (Math.round((10000 * n) / pop) / 10).toLocaleString(), l: "per 1,000 residents (2020 census)" } : null,
      { v: share(violent), l: "violent crime", t: "Murder, rape, sodomy, sexual assault with an object, robbery and aggravated assault: the FBI's definition of violent crime." },
      { v: share(firearm), l: "involved a firearm", t: "As flagged in the police data." },
    ].filter(Boolean);
  }

  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function render(el, list) {
    el.innerHTML = list.map((x) => `<div class="tile"${x.t ? ` title="${esc(x.t)}"` : ""}><div class="v">${esc(x.v)}</div><div class="l">${esc(x.l)}</div></div>`).join("");
  }

  const api = { city, tiles, render };
  if (typeof module !== "undefined" && module.exports) module.exports = api;      // so tests can load this file in Node
  else window.STRIP = api;
})();
