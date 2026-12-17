/* heatscale.js: how big and how strong the Heat layer's glows are at each zoom, with no page code so it can be tested
 * on its own (node --test tests/js/heatscale.test.js).
 *
 * Why this exists. The heat library draws one soft circle per spot, a fixed number of SCREEN pixels wide, and adds the
 * circles up. Left alone that goes wrong at both ends: zoomed out, thousands of fixed-size circles pile up into one blob;
 * zoomed in (near a pin), a single offense already reaches the top color and every point becomes a bull's-eye.
 *
 * So two things follow the zoom:
 *   size     the glow covers about the same patch of GROUND (a block or two) at every zoom, within a minimum and a maximum
 *            size on screen, so it shrinks as you zoom out and grows as you zoom in, then stops growing;
 *   strength the top color is set by what is on screen: the busiest few percent of spots reach it, so zooming in on a
 *            quiet area shows its own pattern instead of one dim dot. Colors therefore mean "busier or quieter than the
 *            rest of THIS view", not a fixed number of offenses (the legend says Fewer / More, not a count).
 *
 *   HEATSCALE.radii(zoom, lat)           { radius, blur } in pixels
 *   HEATSCALE.max(points, radius, blur)  the value that should get the top color; points are [x, y] screen pixels
 *   HEATSCALE.params(zoom, lat, points)  both of the above together
 * The numbers below are the dials; change them here and nowhere else.
 */
(() => {
  const GROUND_M = 200;         // the glow's reach on the ground, in meters (a block or two)
  const MIN_TOTAL = 12;         // smallest reach on screen, px (radius + blur): keeps the city view from turning to dust
  const MAX_TOTAL = 70;         // largest reach on screen, px: keeps the pin view from turning to blobs
  const TOP_SHARE = 0.95;       // the busiest 5% of spots reach the top color
  const TOP_WEIGHT = 0.6;       // circles overlap rather than simply add, so the top color needs a bit less than the raw sum
  const FLOOR = 3;              // never let one or two offenses reach the top color on their own

  const metersPerPixel = (zoom, lat) => 156543.03392 * Math.cos((lat * Math.PI) / 180) / Math.pow(2, zoom);

  function radii(zoom, lat) {
    const total = Math.min(MAX_TOTAL, Math.max(MIN_TOTAL, GROUND_M / metersPerPixel(zoom, lat)));
    const radius = total / 1.8;                       // the glow is about 55% solid core, 45% soft edge
    return { radius, blur: total - radius };
  }

  // Estimates how much glow piles up at each occupied spot (neighbors count less the farther away they are), then
  // takes the level that only the busiest few percent exceed.
  function max(points, radius, blur) {
    if (!points.length) return FLOOR;
    const reach = radius + blur, cell = reach / 2, span = 2;        // the reach is two cells wide
    const key = (i, j) => i * 100003 + j;
    const grid = new Map();
    for (const [x, y] of points) {
      const i = Math.floor(x / cell), j = Math.floor(y / cell), k = key(i, j);
      const c = grid.get(k);
      if (c) c.n++; else grid.set(k, { i, j, n: 1 });
    }
    const piles = [];
    for (const { i, j } of grid.values()) {
      let sum = 0;
      for (let di = -span; di <= span; di++) for (let dj = -span; dj <= span; dj++) {
        const c = grid.get(key(i + di, j + dj));
        if (!c) continue;
        const w = 1 - Math.hypot(di, dj) / (span + 1);
        if (w > 0) sum += c.n * w;
      }
      piles.push(sum);
    }
    piles.sort((a, b) => a - b);
    const top = piles[Math.min(piles.length - 1, Math.floor(TOP_SHARE * piles.length))];
    return Math.max(FLOOR, top * TOP_WEIGHT);
  }

  function params(zoom, lat, points) {
    const { radius, blur } = radii(zoom, lat);
    return { radius, blur, max: max(points, radius, blur) };
  }

  const api = { radii, max, params, metersPerPixel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;      // so tests can load this file in Node
  else window.HEATSCALE = api;
})();
