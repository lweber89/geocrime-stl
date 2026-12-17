(() => {
  "use strict";

  const TYPES = ["Person", "Property", "Society", "Other"];   // worst first: drives colour priority on the map
  const PAGE = 100;
  const DEFAULT_RADIUS = "0.5", TREND_MONTHS = 24;       // the report chart always shows the latest 24 months
  const SUMMARY_LABEL = "Summary";                           // the one word for the numbers-for-this-view panel and its button (Lloyd may change it)
  const CITY_SQ_MILES = 62.11, METERS_PER_MILE = 1609.344;
  const CITY_BOUNDS = [[38.532, -90.32], [38.774, -90.166]];
  const CITY_MAX_MONTHS = 6;                                  // whole-city views are limited to 6 months of dots; a ward or neighborhood can show any period
  // the heat gradient and the area shading are one violet ramp. On the light map more = darker; on the dark map the ramp
  // runs the other way (more = brighter), because a dark violet would vanish into dark tiles.
  const isDark = () => (matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light")
    || document.documentElement.dataset.theme === "dark";
  // Heat is warm (yellow to dark red, the ColorBrewer YlOrRd ramp) on purpose: it shows where offenses cluster, so it
  // reads differently from the violet area shading, which shows a rate per resident. The pale end is nearly clear, so
  // low density fades into the basemap; the same ramp works on light and dark tiles.
  const HEAT = { 0.2: "#ffffb2", 0.4: "#fecc5c", 0.6: "#fd8d3c", 0.8: "#f03b20", 1.0: "#bd0026" };
  const heatRamp = () => HEAT;
  const $ = (id) => document.getElementById(id);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const { title } = CRIME;
  const typeColor = (t) => css("--type-" + t.toLowerCase());
  const DATE = { month: "short", day: "numeric", year: "numeric" };
  const fmtDate = (a) => a.date.toLocaleString("en-US", a.est ? DATE : { ...DATE, hour: "numeric", minute: "2-digit" });

  let D, filtered = [], sortKey = "t", sortDir = -1, page = 0, open = new Set();
  let map, pointLayer, heatLayer, heatPts = [], layerChoice = "auto";   // "auto" picks by date span; the buttons override it
  const DEFAULT_WHEN = "latest";                 // the map opens on the latest month
  let when = DEFAULT_WHEN, panel = null, cityLimited = false, bounds = null, priorInfo = null, cityStrip = null, curSel = null, summaryOn = false, lastScope = "", violentMap = null, allCats = null;
  let wardLayer, outlineLayer, wardCounts = new Map(), nbhdCounts = new Map(), wardFeatures = new Map(), nbhdFeatures = new Map(), wardNbhds = new Map();
  let addrLayer, ringLayer, center = null, curMatches = null, pinMode = false;   // center: the searched address and radius, or null
  let addrSource = "";                                                          // which lookup service found the searched address (shown in the report)
  const incCount = new Map();

  // ------------------------------------------------------------ filters
  const FIELDS = ["q", "ward", "nbhd", "pt", "lbl", "radius", "cats", "vc"];   // pt = "lat,lon" of a searched address; cats = the ticked offense categories, joined with |

  // ---- date ranges: calendar months, because the City publishes whole months (no "last 7 days")
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const monLabel = (key) => `${MON[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const monStart = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
  const monEnd = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0, 23, 59, 59);
  const fmtDay = (d) => d.toLocaleDateString("en-US", DATE);

  const monKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const monthsIn = (from, to) => (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + 1;

  // The chosen period as { from, to } Dates. A picked month wins over the preset menu.
  function rangeBounds(f) {
    const r = WHEN.resolve(f.when, D.months.map((x) => x.m)) || WHEN.resolve(DEFAULT_WHEN, D.months.map((x) => x.m));
    return { from: monStart(r.from), to: monEnd(r.to) };
  }

  // The When button and its panel. Whole-city views are limited to six months of dots (see apply), which the panel enforces.
  // The Where button. The hidden ward and neighborhood menus (#ward, #nbhd) still hold the choice, so every rule that reads
  // them (filtering, shading, zoom, the link) is unchanged: the panel sets a menu and fires its change event.
  // The What button, the same way: the hidden #cats (categories joined with |), #vc and #fa hold the choice. The panel works on a
  // draft and calls onChange once, when Show on map is pressed.
  let whatPanel = null, whatCounts = null;
  const catList = (v) => String(v || "").split("|").filter(Boolean);
  const whatValue = () => ({ cats: catList($("cats").value), vc: $("vc").value === "1", fa: $("fa").checked });
  const syncWhat = () => { if (whatPanel) whatPanel.set(whatValue()); };
  function buildWhatPanel() {
    whatPanel = WHATPANEL.mount($("what"), {
      groups: WHAT.groups(D), violent: WHAT.violentCats(D.records), value: whatValue(), groupB: CRIME.groupBOn(), counts: () => whatCounts, applyLabel: "Show on map",
      onChange: (v) => {
        $("cats").value = v.cats.join("|"); $("vc").value = v.vc ? "1" : ""; $("fa").checked = v.fa;
        $("cats").dispatchEvent(new Event("change"));
      },
      onGroupB: (on) => CRIME.setGroupB(on),                   // loads or drops the arrest-only rows: reloads the page, keeping this choice in the link
    });
  }
  let wherePanel = null;
  const whereValue = () => ({ ward: $("ward").value, nbhd: $("nbhd").value, pt: $("pt").value, lbl: $("lbl").value });
  const syncWhere = () => { if (wherePanel) wherePanel.set(whereValue()); };
  function buildWherePanel() {
    wherePanel = WHEREPANEL.mount($("where"), {
      wards: D.wards ? D.wards.features.map((f) => String(f.properties.ward)).sort((a, b) => a - b) : [], nbhds: D.nbhds, value: whereValue(),
      radiusLabel: () => RADIUS.label($("radius").value),
      addressHint: "Use the address box above, or the Drop a pin button.",
      onChange: (v) => {
        $("ward").value = v.ward; $("nbhd").value = v.nbhd;          // the panel sends the whole place: at most one of the two is set
        $(v.nbhd ? "nbhd" : "ward").dispatchEvent(new Event("change"));
      },
      onClearAddress: () => { clearAddress(); apply(); zoomToScope(); },
    });
  }

  function buildWhenPanel() {
    panel = WHENPANEL.mount($("when"), {
      keys: D.months.map((x) => x.m), value: when,
      limitNote: "Longer periods are available when you choose a ward, a neighborhood or search an address.",
      onChange: (w) => { when = w; layerChoice = "auto"; apply(); },
    });
  }

  function readFilters() {
    const f = {};
    for (const k of FIELDS) f[k] = $(k).value;
    f.when = when;
    f.fa = $("fa").checked;
    return f;
  }

  // Keep the words beside the distance slider (and its screen-reader text) in step with its value.
  function syncRadiusUI() {
    const text = RADIUS.label($("radius").value);
    $("radiusOut").textContent = text;
    $("radius").setAttribute("aria-valuetext", text);
  }

  function writeHash(f) {
    const p = new URLSearchParams();
    for (const k of FIELDS) if (f[k] && !(k === "radius" && f[k] === DEFAULT_RADIUS)) p.set(k, f[k]);
    if (f.when !== DEFAULT_WHEN) p.set("when", f.when);
    if (f.fa) p.set("fa", "1");
    CRIME.carryGroupB(p);
    history.replaceState(null, "", p.toString() ? "#" + p : location.pathname);
    const charts = document.querySelector('a[data-nav="charts"]');       // the Charts page opens on the same area and filters
    if (charts) charts.href = "charts.html" + (p.toString() ? "#" + p : "");
    // Hotspots is paused (no nav link, so `hot` is null and this does nothing); it applies again when the link comes back
    const hot = document.querySelector('a[data-nav="hotspots"]');          // Hotspots takes the category, firearm and (when it has a matching preset) the period
    if (hot) hot.href = FILTERS.link("hotspots", { ...FILTERS.parse(p.toString()), when: f.when });      // Hotspots takes the map's period too, even the default (Charts keeps its own 12 months)
  }

  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    for (const k of FIELDS) if (p.has(k)) $(k).value = p.get(k);
    if (p.has("radius")) $("radius").value = RADIUS.snap(p.get("radius"));     // older or hand-edited links may hold an in-between or junk distance
    $("address").value = $("pt").value ? $("lbl").value : "";
    if ($("pt").value) { $("ward").value = ""; $("nbhd").value = ""; }   // a spot and a ward/neighborhood never go together (old links might)
    when = FILTERS.parse(location.hash).when || DEFAULT_WHEN;      // reads when, and the older range and month; unknown periods fall back
    if (!WHEN.resolve(when, D.months.map((x) => x.m))) when = DEFAULT_WHEN;
    panel.set(when);
    const w = WHAT.fromLink(FILTERS.parse(location.hash), D);      // reads cats, and the older cat and hide; drops categories the data does not have
    $("cats").value = w.cats.join("|"); $("vc").value = w.vc ? "1" : ""; $("fa").checked = w.fa;
  }

  function resetControls() {
    for (const k of ["q", "ward", "cats", "vc", "nbhd", "pt", "lbl", "address"]) $(k).value = "";
    $("radius").value = DEFAULT_RADIUS;
    setAddrMsg("");
    $("fa").checked = false;
    when = DEFAULT_WHEN; panel.set(when);
    layerChoice = "auto";
  }

  // "All Other Offenses" is the police catch-all, so it would top every ranking and say nothing. It is left out of "most common"
  // lists (unless it is all there is), and still counted everywhere else.
  const CATCH_ALL = "All Other Offenses";
  const rankCategories = (counts) => {
    const all = [...counts.entries()], named = all.filter(([c]) => c !== CATCH_ALL);
    return (named.length ? named : all).sort((a, b) => b[1] - a[1]);
  };


  function apply() {
    syncRadiusUI();
    let f = readFilters();
    // Whole-city views are limited to 6 months; longer periods need a ward, neighborhood or address search.
    center = null;
    if (f.pt) {
      const [la, lo] = f.pt.split(",").map(Number);
      if (Number.isFinite(la) && Number.isFinite(lo)) center = { lat: la, lon: lo, m2: (RADIUS.snap(f.radius) * METERS_PER_MILE) ** 2, kx: 111320 * Math.cos((la * Math.PI) / 180) };
    }
    // around a single spot the ward and neighborhood menus are locked; "Clear address" is the way back to them
    for (const id of ["ward", "nbhd"]) {
      $(id).disabled = !!center;
      $(id).title = center ? "Clear the address or pin to choose a ward or neighborhood." : "";
    }
    const citywide = !f.ward && !f.nbhd && !center && !f.q.trim();
    cityLimited = false;
    panel.setLimit(citywide ? CITY_MAX_MONTHS : null);
    if (citywide && WHEN.resolve(when, D.months.map((x) => x.m)).n > CITY_MAX_MONTHS) { when = "l6"; panel.set(when); f = readFilters(); cityLimited = true; }
    writeHash(f);
    bounds = rangeBounds(f);
    const { from, to } = bounds;
    const n = monthsIn(from, to);
    const terms = f.q.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const near = (a) => a.lat != null && ((a.lat - center.lat) * 110540) ** 2 + ((a.lon - center.lon) * center.kx) ** 2 <= center.m2;
    const sel = { cats: catList(f.cats), vc: f.vc === "1", fa: f.fa };          // the What choice
    const matches = (a, withWard = true, withArea = true, withNbhd = true, withCat = true) => {
      if (withArea && center && !near(a)) return false;
      if (withWard && f.ward && a.ward !== f.ward) return false;
      if (withNbhd && f.nbhd && a.nbhd !== f.nbhd) return false;
      if (!WHAT.matches(a, withCat ? sel : { ...sel, cats: [] })) return false;
      return !terms.length || terms.every((t) => a.text.includes(t));
    };
    curMatches = matches; curSel = sel;
    // the numbers in the category menu: offenses of each category in the chosen period and area (ignoring the category choice itself)
    const catCounts = new Map();
    for (const a of D.records) if (a.date >= from && a.date <= to && matches(a, true, true, true, false)) catCounts.set(a.cat, (catCounts.get(a.cat) || 0) + 1);
    whatCounts = catCounts;                              // shown beside each category in the What panel
    filtered = D.records.filter((a) => a.date >= from && a.date <= to && matches(a));
    // counts for the ward and neighborhood maps ignore the ward and neighborhood filters, so every area stays on the map
    wardCounts = new Map(); nbhdCounts = new Map();
    for (const a of D.records) if (a.date >= from && a.date <= to && matches(a, false, true, false)) {
      if (a.ward) wardCounts.set(a.ward, (wardCounts.get(a.ward) || 0) + 1);
      if (a.nbhd) nbhdCounts.set(a.nbhd, (nbhdCounts.get(a.nbhd) || 0) + 1);
    }

    // the comparison period (see when.js): the same months last year for Year to date, otherwise the same number of months right before
    const pp = WHEN.prior(when, D.months.map((x) => x.m)), ppSet = pp ? new Set(pp.months) : null;
    priorInfo = pp ? { count: D.records.filter((a) => ppSet.has(a.t.slice(0, 7)) && matches(a)).length, label: pp.label } : null;
    cityStrip = { ...STRIP.city(D.records, from, to, ppSet), priorLabel: pp ? pp.label : "" };      // the citywide strip ignores Where and What
    page = 0;
    $("addrClear").hidden = !center;
    $("radiusBox").hidden = !center;
    syncWhere(); syncWhat();
    renderAll();
    // choosing a ward or neighborhood opens the Summary once; after that it only refreshes (or stays closed if you closed it)
    const scopeKey = center ? "" : f.nbhd ? "n:" + f.nbhd : f.ward ? "w:" + f.ward : "";
    if (scopeKey && scopeKey !== lastScope) summaryOn = true;
    lastScope = scopeKey;
    if (center || summaryOn) openReport(); else closePanel();
  }

  // ------------------------------------------------------------ tiles
  function changeTile(n) {
    if (!priorInfo) return ["–", "change vs. the previous period (not enough history)"];
    const p = priorInfo.count;
    if (!p) return ["–", `change vs. ${priorInfo.label} (none reported)`];
    const t = CRIME.pct(n, p);
    return [t, `vs. ${priorInfo.label} (${p.toLocaleString()} offenses)`, t === "No change" ? "sm" : ""];
  }

  // offenses per 1,000 residents (2020 census), for the selected neighborhood or ward, or the whole city
  function rateTile(n) {
    if (center) return null;                                   // no population for a circle
    const w = $("ward").value, nb = $("nbhd").value;
    let pop = 0, where = "whole city";
    if (nb && nbhdFeatures.has(nb)) { pop = nbhdFeatures.get(nb).properties.pop; where = nb; }
    else if (nb) return null;
    else if (w) { pop = wardFeatures.get(w)?.properties.pop || 0; where = "Ward " + w; }
    else pop = [...wardFeatures.values()].reduce((x, f) => x + f.properties.pop, 0);
    if (!pop) return null;
    return [(Math.round((10 * 1000 * n) / pop) / 10).toLocaleString(), `offenses per 1,000 residents in this period (${where}, 2020 census)`];
  }

  // the strip at the top: the whole city in the chosen period, the same on every Where and What choice (see strip.js)
  function renderTiles() {
    const pop = [...wardFeatures.values()].reduce((x, f) => x + f.properties.pop, 0);
    STRIP.render($("tiles"), STRIP.tiles({ ...cityStrip, pop, pct: CRIME.pct }));
    $("stripcap").textContent = "Citywide · " + periodText();
  }

  // ------------------------------------------------------------ map
  function initMap() {
    map = L.map("map", { preferCanvas: true, zoomSnap: 0.25 }).fitBounds(CITY_BOUNDS);
    CRIME.lockExtent(map, CITY_BOUNDS);                // no zooming out past the whole city, no dragging far off it
    const dark = matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light"
              || document.documentElement.dataset.theme === "dark";
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, className: dark ? "tiles-dark" : "tiles-light",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    // the city limit stays on every view, so the map never looks bare
    if (D.city) L.geoJSON(D.city, { interactive: false, style: { color: css("--outline"), weight: 2.5, opacity: 0.85, fill: false } }).addTo(map);
    pointLayer = L.layerGroup().addTo(map);
    map.on("zoomend", () => { if (heatLayer) heatLayer.setOptions(heatOptions()); });      // the glow's size and strength follow the zoom
    map.on("click", (e) => { if (pinMode) { setPinMode(false); dropPin(e.latlng.lat, e.latlng.lng); } });
    document.querySelectorAll(".maptools button[data-layer]").forEach((b) => b.addEventListener("click", () => {
      layerChoice = b.dataset.layer;
      setShadeMenu(false);
      renderMap();
    }));
    $("shadeBtn").addEventListener("click", () => setShadeMenu($("shadeMenu").hidden));
    document.addEventListener("click", (e) => { if (!e.target.closest || !e.target.closest("#shadeWrap")) setShadeMenu(false); });
    legendForDots();
  }

  // the "Shade by area" menu (Wards, Neighborhoods) on the map
  function setShadeMenu(open) {
    $("shadeMenu").hidden = !open;
    $("shadeBtn").setAttribute("aria-expanded", String(open));
  }

  // ---- details panel: opens when a dot is clicked
  function openPanel(list) {
    const fromSummary = summaryOn || !!center;
    summaryOn = false;                       // the dots' details replace the Summary until it is asked for again
    list = [...list].sort((a, b) => b.date - a.date);
    const first = list[0];
    const shown = list.slice(0, 100);
    $("pTitle").textContent = first.loc || "Unknown location";
    $("pSub").textContent = `${list.length} offense${list.length > 1 ? "s" : ""} in ${bounds ? monLabel(monKey(bounds.from)) + (monthsIn(bounds.from, bounds.to) > 1 ? " – " + monLabel(monKey(bounds.to)) : "") : "this period"}`;
    $("pBody").innerHTML = shown.map((a) => {
      const n = incCount.get(a.inc) || 1;
      return `<div class="pitem">
        <div class="sev"><i style="background:${typeColor(a.type)}"></i><strong>${esc(a.cat)}</strong>${flags(a)}</div>
        <div>${esc(title(a.off))}</div>
        <div class="muted">${esc(fmtDate(a))}${a.est ? " (exact time not recorded)" : ""} · ${esc(a.nbhd)}${a.ward ? " · Ward " + esc(a.ward) : ""}${a.district && a.district !== "0" ? " · District " + esc(a.district) : ""}</div>
        <div class="muted">Incident #${esc(a.inc)}${n > 1 ? ` · ${n} offenses in this incident (<a href="#" class="inc" data-inc="${esc(a.inc)}" data-month="${esc(a.t.slice(0, 7))}">show all</a>)` : ""}</div>
      </div>`;
    }).join("") + (list.length > shown.length ? `<p class="muted">Showing the newest ${shown.length} of ${list.length}. Use the list or download for the rest.</p>` : "")
      + (first.addr ? `<p><a href="#" class="addr" data-addr="${esc(first.addr)}">Show only this address</a></p>` : "")
      + (fromSummary ? `<p><a href="#" class="back">← Back to the ${SUMMARY_LABEL.toLowerCase()}</a></p>` : "");
    $("panel").hidden = false;
    $("panel").scrollTop = 0;
    map.invalidateSize();
    if (first.lat != null) map.panTo([first.lat, first.lon]);
  }

  // ---- the address report: a summary of the circle around a searched address
  const periodText = () => (monthsIn(bounds.from, bounds.to) === 1 ? monLabel(monKey(bounds.from)) : `${monLabel(monKey(bounds.from))} – ${monLabel(monKey(bounds.to))}`);

  function trendSvg(monthly) {
    const keys = [...monthly.keys()].slice(-TREND_MONTHS), vals = keys.map((k) => monthly.get(k));
    const W = 320, H = 96, base = 20, top = 6, bw = W / keys.length, max = Math.max(1, ...vals);
    const lo = monKey(bounds.from), hi = monKey(bounds.to);
    const bars = keys.map((k, i) => {
      const h = Math.max(vals[i] ? 1.5 : 0, (vals[i] / max) * (H - base - top));
      return `<rect class="bar${k >= lo && k <= hi ? " on" : ""}" x="${(i * bw + 0.5).toFixed(1)}" y="${(H - base - h).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${h.toFixed(1)}"><title>${monLabel(k)}: ${vals[i].toLocaleString()} offenses</title></rect>`;
    }).join("");
    // a year label under each January, so the bars can be read against the calendar
    const ticks = keys.map((k, i) => (k.endsWith("-01")
      ? `<line x1="${(i * bw).toFixed(1)}" x2="${(i * bw).toFixed(1)}" y1="${H - base}" y2="${H - base + 4}" class="tick"/><text x="${(i * bw + 2).toFixed(1)}" y="${H - 4}" class="ax">${k.slice(0, 4)}</text>` : "")).join("");
    return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="Offenses per month in this view, latest ${keys.length} months">${bars}${ticks}
      <text x="${W}" y="${H - 4}" text-anchor="end" class="ax">${monLabel(keys.at(-1))}</text></svg>`;
  }

  // The Summary: the numbers for the view you are looking at (an address or pin, a neighborhood, a ward, or the whole city),
  // in the chosen period and the chosen What. The strip above the map stays citywide; this is where the view's numbers live.
  // A share that the choice itself fixes (100% violent under "Violent crime") is left out; see WHAT.shareRules.
  function openReport() {
    summaryOn = true;
    const f = readFilters(), n = filtered.length;
    const miles = center ? RADIUS.snap(f.radius) : 0;
    const scope = center ? "Within " + RADIUS.label(miles) : f.nbhd ? f.nbhd : f.ward ? "Ward " + f.ward : "Whole city";
    const within = center ? RADIUS.label(miles) : scope;
    const placePhrase = center ? "within " + within : scope === "Whole city" ? "in the whole city" : "in " + scope;
    const rules = WHAT.shareRules(curSel, violentMap || (violentMap = WHAT.violentCats(D.records)), allCats || (allCats = [...new Set(D.records.map((a) => a.cat))]));
    const maxType = Math.max(1, ...TYPES.map((t) => filtered.filter((a) => a.type === t).length));
    const typeRows = TYPES.map((t) => {
      const c = filtered.filter((a) => a.type === t).length;
      return `<div class="rep-row"><span class="rep-name"><i style="background:${typeColor(t)}"></i>${esc(t)}</span><span class="rep-bar"><b style="width:${(100 * c / maxType).toFixed(1)}%;background:${typeColor(t)}"></b></span><span class="rep-n">${c.toLocaleString()}</span></div>`;
    }).join("");
    const cats = new Map();
    filtered.forEach((a) => cats.set(a.cat, (cats.get(a.cat) || 0) + 1));
    const top = rankCategories(cats).slice(0, 5)
      .map(([c, k]) => `<li>${esc(c)} <span class="muted">${k.toLocaleString()}</span></li>`).join("");
    const catchAll = cats.get(CATCH_ALL) || 0, catchNote = catchAll && cats.size > 1
      ? `<p class="muted small">Not ranked: ${catchAll.toLocaleString()} offenses in "${CATCH_ALL}", the police catch-all category. They are included in every total.</p>` : "";
    const mostCommon = rules.topCategory ? `<h3>Most common</h3><ol class="rep-top">${top || '<li class="muted">None reported</li>'}</ol>${catchNote}` : "";

    const monthly = new Map(D.months.map((x) => [x.m, 0]));       // every month, whatever period is chosen
    for (const a of D.records) if (curMatches(a)) { const m = a.t.slice(0, 7); monthly.set(m, (monthly.get(m) || 0) + 1); }
    const peak = [...monthly].slice(-TREND_MONTHS).sort((x, y) => y[1] - x[1])[0];

    // the whole city under the same What choice, for "share of the city" and the density comparison
    const cityCount = D.records.filter((a) => a.date >= bounds.from && a.date <= bounds.to && curMatches(a, false, false, false)).length;
    const fmt = (x) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10).toLocaleString();
    const ch = changeTile(n), rate = rateTile(n);
    const share = (x) => (n ? Math.round((100 * x) / n) + "%" : "–");
    const shares = [
      rules.violent ? `<strong>${share(filtered.filter((a) => a.violent).length)}</strong> <span class="muted" title="Calculated using the FBI definition">violent crime</span>` : "",
      rules.firearm ? `<strong>${share(filtered.filter((a) => a.firearm).length)}</strong> <span class="muted">involved a firearm</span>` : "",
    ].filter(Boolean).map((x) => `<p class="rep-change">${x}</p>`).join("");

    let where = "", context = "", sub = `${scope} · ${periodText()}`;
    if (center) {
      const wd = wardAt(center.lat, center.lon), nb = neighborhoodAt(center.lat, center.lon);
      where = (wd || nb ? `<p class="rep-where small">Located in ${[
        wd ? `<a href="#" data-ward="${esc(wd)}">Ward ${esc(wd)}</a>` : "", nb ? `<a href="#" data-nbhd="${esc(nb)}">${esc(nb)}</a>` : ""].filter(Boolean).join(" · ")}</p>` : "")
        + `<p class="muted small">${addrSource ? `Address found by ${esc(addrSource)}. ` : ""}Drag the pin on the map to move the center.</p>`;
      const here = n / (Math.PI * miles * miles), cityDensity = cityCount / CITY_SQ_MILES;
      context = `<h3>For context</h3>
      <p class="small">About <strong>${fmt(here)}</strong> offenses per square mile here, compared with <strong>${fmt(cityDensity)}</strong> across the whole city in the same period. A circle near the city limit includes land outside the city, which lowers the local figure.</p>`;
    } else if (f.ward || f.nbhd) {
      where = `<p class="muted small">${cityCount ? `<strong>${Math.round((100 * n) / cityCount)}%</strong> of the city's ${cityCount.toLocaleString()} offenses in this period.` : ""}</p>`;
    }
    $("pTitle").textContent = center ? ($("lbl").value || "Your address") : `${SUMMARY_LABEL}: ${scope}`;
    $("pSub").textContent = sub;
    $("pBody").innerHTML = `<div class="rep">
      <div class="rep-big">${n.toLocaleString()}</div>
      <div class="muted">reported offenses ${esc(placePhrase)} (${esc(periodText())})</div>
      ${where}
      <p class="rep-change"><strong>${esc(ch[0])}</strong> <span class="muted">${esc(ch[1])}</span></p>
      ${rate && !center ? `<p class="rep-change"><strong>${esc(rate[0])}</strong> <span class="muted">${esc(rate[1])}</span></p>` : ""}
      ${shares}
      <h3>By type</h3>${typeRows}
      ${mostCommon}
      <h3>Month by month</h3>${trendSvg(monthly)}
      <p class="muted small">Offenses per month ${esc(placePhrase)}, latest ${Math.min(TREND_MONTHS, D.months.length)} months. Darker bars are the period you chose.${peak && peak[1] ? ` Busiest month: ${monLabel(peak[0])} (${peak[1].toLocaleString()}).` : ""}</p>
      ${context}
      <p class="muted small">These are reported offenses, not a measure of how safe a place is. Stores, hospitals and other busy places produce many reports. Click a dot on the map for the details.</p>
    </div>`;
    $("panel").hidden = false;
    $("panel").scrollTop = 0;
    map.invalidateSize();
  }

  // ---- address search
  function setAddrMsg(text) { $("addrMsg").textContent = text; }

  function inRing(ring, x, y) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  function pointInGeom(g, lat, lon) {
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    return polys.some((p) => inRing(p[0], lon, lat) && !p.slice(1).some((h) => inRing(h, lon, lat)));
  }

  // true if the point is inside the City of St. Louis (the real outline, not a box)
  function pointInCity(lat, lon) {
    return D.city && D.city.geometry ? pointInGeom(D.city.geometry, lat, lon) : GEO.inCity(lat, lon);
  }

  function wardAt(lat, lon) {
    for (const [w, ft] of wardFeatures) if (pointInGeom(ft.geometry, lat, lon)) return w;
    return null;
  }

  function neighborhoodAt(lat, lon) {
    for (const ft of nbhdFeatures.values()) if (pointInGeom(ft.geometry, lat, lon)) return ft.properties.name;
    return null;
  }

  function clearAddress() { for (const k of ["pt", "lbl", "address"]) $(k).value = ""; setAddrMsg(""); }

  async function searchAddress(e) {
    e.preventDefault();
    const text = $("address").value.trim();
    if (!text) { setAddrMsg("Type a street address, for example 1200 Market St."); return; }
    setAddrMsg("Looking up that address…");
    try {
      await showAddressResult(await GEO.find(text, { contains: pointInCity }));
    } catch (err) {                                   // never fail silently
      console.error(err);
      setAddrMsg("Something went wrong while showing that address. Please try again.");
    }
  }


  // Make a point (a found address, a dropped pin, or the device's location) the area to report on.
  function placePoint(lat, lon, label, { text = "", zoom = true, msg = "", source = "" } = {}) {
    addrSource = source;
    $("pt").value = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    $("lbl").value = label;
    $("address").value = text;
    $("ward").value = ""; $("nbhd").value = "";
    apply();                                                   // the chosen map layer (dots, heat...) is kept; ward/neighborhood shading falls back to dots around a spot
    if (zoom) zoomToScope();
    setAddrMsg(msg);
  }

  // A pin placed on the map or dragged to a new spot.
  function dropPin(lat, lon, { zoom = true } = {}) {
    if (!pointInCity(lat, lon)) {
      setAddrMsg("That spot is outside the City of St. Louis. This map only has reports from the city police department.");
      renderAddress();                                           // put a dragged pin back where it was
      return;
    }
    const nb = neighborhoodAt(lat, lon);
    placePoint(lat, lon, nb ? `Pin in ${nb}` : "Pin on the map", { zoom });
  }

  function setPinMode(on) {
    pinMode = on;
    $("pinBtn").setAttribute("aria-pressed", String(on));
    $("pinBtn").textContent = on ? "Cancel pin" : "Drop a pin";
    $("map").classList.toggle("pinning", on);
    if (on) setAddrMsg("Click the map where you want the center. Press Esc to cancel.");
    else if (/Click the map/.test($("addrMsg").textContent)) setAddrMsg("");
  }

  function useMyLocation() {
    if (!navigator.geolocation) { setAddrMsg("This browser cannot share your location. Type an address or drop a pin instead."); return; }
    setAddrMsg("Finding your location… your browser may ask for permission.");
    navigator.geolocation.getCurrentPosition((pos) => {
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      if (!pointInCity(lat, lon)) { setAddrMsg("Your location is outside the City of St. Louis. This map only has reports from the city police department."); return; }
      const nb = neighborhoodAt(lat, lon);
      placePoint(lat, lon, nb ? `Your location, in ${nb}` : "Your location", {
        msg: accuracy > 300 ? `Your device reported about ${Math.round(accuracy)} meters of accuracy, so drag the pin if it is off.` : "",
      });
    }, (err) => {
      setAddrMsg(err && err.code === 1
        ? "Location sharing was blocked. You can allow it in your browser's site settings, or type an address or drop a pin instead."
        : "We could not get your location. Type an address or drop a pin instead.");
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }

  async function showAddressResult(r) {
    if (r.status === "ok") {
      placePoint(r.lat, r.lon, r.label, { text: r.label, source: r.source });
    } else if (r.status === "outside") {
      setAddrMsg("That address is outside the City of St. Louis. This map only has reports from the city police department.");
    } else if (r.status === "error") {
      setAddrMsg("The address lookup services did not respond. Check your connection and try again in a moment.");
    } else {
      setAddrMsg("We could not find that address. Try the street number and street name, like 1200 Market St.");
    }
  }

  function closePanel() {
    summaryOn = false;
    if (!$("panel") || $("panel").hidden) return;
    $("panel").hidden = true;
    map && map.invalidateSize();
  }

  // ---- ward map: each ward shaded by offenses per 1,000 residents, in five equal-sized groups of wards
  const WARD_LIGHT = ["#e3d8f1", "#d3c3e8", "#a687cf", "#7a4fb0", "#4d2a82"];        // violet: apart from every offense-type colour
  const WARD_DARK = ["#3b2466", "#5e3694", "#8a63bf", "#bda3df", "#ece3f7"];
  const wardColors = () => (isDark() ? WARD_DARK : WARD_LIGHT);
  const NO_RATE_COLOR = "#b9b7b0";

  const MIN_RATE_POP = 500;      // neighborhoods with fewer residents get a count but no rate (parks, industrial areas)

  // Shade each ward or neighborhood by offenses per 1,000 residents, in five equal-sized groups of areas.
  function renderAreas(kind) {
    const isW = kind === "wards";
    const feats = isW ? wardFeatures : nbhdFeatures, counts = isW ? wardCounts : nbhdCounts;
    const key = (ft) => (isW ? String(ft.properties.ward) : ft.properties.name);
    const label = (k) => (isW ? `Ward ${k}` : k);
    const rated = (ft) => ft.properties.pop >= (isW ? 1 : MIN_RATE_POP);
    const rate = (ft) => ((counts.get(key(ft)) || 0) / ft.properties.pop) * 1000;
    const rates = [...feats.values()].filter(rated).map(rate).sort((x, y) => x - y);
    const brk = [1, 2, 3, 4].map((i) => rates[Math.floor((i * rates.length) / 5)]);        // quintile cut points
    const cls = (r) => brk.filter((b) => r >= b).length;
    const sel = isW ? $("ward").value : $("nbhd").value;
    // with a ward chosen, the neighborhoods that lie in it stay bright and the rest fade (and the reverse is not needed)
    const inWard = !isW && $("ward").value ? wardNbhds.get($("ward").value) : null;
    const dim = (k) => (sel ? sel !== k : inWard ? !inWard.has(k) : false);
    const fmt = (x) => (Math.round(x * 10) / 10).toLocaleString();
    const WARD_COLORS = wardColors();       // must come before the layer: its style function reads it
    wardLayer = L.geoJSON({ type: "FeatureCollection", features: [...feats.values()] }, {
      style: (ft) => {
        const k = key(ft), d = dim(k);
        return { fillColor: rated(ft) ? WARD_COLORS[cls(rate(ft))] : NO_RATE_COLOR, fillOpacity: d ? 0.25 : 0.7,
                 color: css("--ink"), weight: sel === k ? 3 : 1, opacity: d ? 0.4 : 0.8 };
      },
      onEachFeature: (ft, layer) => {
        const k = key(ft), n = counts.get(k) || 0, pop = ft.properties.pop;
        layer.bindTooltip(`<strong>${esc(label(k))}</strong><br>` + (rated(ft)
          ? `${fmt(rate(ft))} offenses per 1,000 residents<br>${n.toLocaleString()} offenses · population ${pop.toLocaleString()}`
          : `${n.toLocaleString()} offenses<br>Too few residents (${pop.toLocaleString()}) for a rate`), { sticky: true });
        layer.on("click", () => (isW ? selectWard(k) : selectNbhd(k)));
      },
    }).addTo(map);
    const edges = [rates[0], ...brk, rates.at(-1)];
    $("legend").innerHTML = `<div style="margin-bottom:4px"><strong>Offenses per 1,000 residents</strong></div>` + WARD_COLORS.map((c, i) =>
      `<div><i style="background:${c};width:14px;height:14px;border-radius:3px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)"></i>${fmt(edges[i])} – ${fmt(edges[i + 1])}</div>`).join("")
      + (isW ? "" : `<div><i style="background:${NO_RATE_COLOR};width:14px;height:14px;border-radius:3px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)"></i>Fewer than ${MIN_RATE_POP} residents</div>`)
      + `<div class="muted" style="margin-top:4px">${isDark() ? "Brightest" : "Darkest"} = highest fifth of ${isW ? "wards" : "neighborhoods"}</div>`;
  }

  // Subtle blue outlines that follow the area: wards for the whole city, neighborhoods inside a chosen ward,
  // and the chosen neighborhood on its own. They never take clicks, so the dots stay clickable.
  function renderOutlines() {
    if (outlineLayer) { map.removeLayer(outlineLayer); outlineLayer = null; }
    const ward = $("ward").value, nb = $("nbhd").value;
    let thin = [], thick = [];
    if (nb) thick = [nbhdFeatures.get(nb)];
    else if (ward) { thick = [wardFeatures.get(ward)]; thin = [...(wardNbhds.get(ward) || [])].map((n) => nbhdFeatures.get(n)); }
    else thin = [...wardFeatures.values()];
    const feats = [...thin, ...thick].filter(Boolean);
    if (!feats.length) return;
    const heavy = new Set(thick.filter(Boolean));
    outlineLayer = L.geoJSON({ type: "FeatureCollection", features: feats }, {
      interactive: false,
      style: (ft) => (heavy.has(ft) ? { color: css("--outline"), weight: 2.5, opacity: 0.9, fill: false } : { color: css("--outline"), weight: 1, opacity: 0.55, fill: false }),
    }).addTo(map);
  }

  // After a search (an incident number): fit the map to the dots found. Offenses with no dot (withheld or not mapped) are in the list only.
  function zoomToMatches() {
    const pts = filtered.filter((a) => a.lat != null && !a.masked);
    if (!pts.length || pts.length > 300) return;                 // nothing to show, or too many to be a lookup: leave the map as it is
    const lats = pts.map((a) => a.lat), lons = pts.map((a) => a.lon), pad = 0.0015;
    map.fitBounds([[Math.min(...lats) - pad, Math.min(...lons) - pad], [Math.max(...lats) + pad, Math.max(...lons) + pad]], { padding: [20, 20], maxZoom: 17 });
  }

  // Zoom to the chosen neighborhood or ward, or back out to the whole city.
  function zoomToScope() {
    if (center) {
      const r = Math.sqrt(center.m2), dy = r / 110540, dx = r / center.kx;      // radius in degrees of latitude / longitude
      map.fitBounds([[center.lat - dy, center.lon - dx], [center.lat + dy, center.lon + dx]], { padding: [20, 20] });
      return;
    }
    const ft = nbhdFeatures.get($("nbhd").value) || wardFeatures.get($("ward").value);
    map.fitBounds(ft ? L.geoJSON(ft).getBounds() : CITY_BOUNDS, { padding: [20, 20] });
  }

  function selectWard(w) {
    $("ward").value = w;
    $("nbhd").value = "";
    layerChoice = "points";
    apply();
    zoomToScope();
  }

  function legendForDots() {
    const swatch = (t) => `<i style="background:${t === "Other" ? "var(--other-dot)" : typeColor(t)};width:12px;height:12px"></i>`;
    $("legend").innerHTML = TYPES.map((t) => `<div>${swatch(t)}${esc(t)}</div>`).join("")
      + `<div class="muted" style="margin-top:4px">Larger circle = more offenses at that spot</div>`;
  }

  // the legend for the heat layer: the ramp itself, so the colours mean something
  // Size and strength of the glows for the current zoom and what is on screen (see heatscale.js). maxZoom is set to the
  // current zoom so the library's own zoom scaling is off: heatscale.js does that job.
  function heatOptions() {
    const z = map.getZoom(), view = map.getBounds().pad(0.2), xy = [];
    for (const a of heatPts) if (view.contains([a.lat, a.lon])) { const p = map.project([a.lat, a.lon], z); xy.push([p.x, p.y]); }
    const h = HEATSCALE.params(z, map.getCenter().lat, xy);
    return { radius: h.radius, blur: h.blur, max: h.max, maxZoom: z, minOpacity: 0.05, gradient: heatRamp() };
  }

  function legendForHeat() {
    const stops = Object.entries(heatRamp()).sort((x, y) => x[0] - y[0]).map(([p, c]) => `${c} ${Math.round(p * 100)}%`).join(", ");   // numeric order: the key "1.0" would otherwise sort first
    $("legend").innerHTML = `<div style="margin-bottom:4px"><strong>Heat</strong></div>`
      + `<div class="heatbar" style="background:linear-gradient(to right, ${stops})"></div>`
      + `<div class="heatends"><span>Fewer offenses nearby</span><span>More</span></div>`
      + `<div class="muted" style="margin-top:4px">Shows where offenses cluster, compared with the rest of this view. Colors change as you zoom. Switch to Locations to see the types.</div>`;
  }

  // the searched address: a ring showing the radius, and a dot on the address itself
  function renderAddress() {
    if (addrLayer) { map.removeLayer(addrLayer); addrLayer = null; ringLayer = null; }
    if (!center) return;
    ringLayer = L.circle([center.lat, center.lon], { radius: Math.sqrt(center.m2), color: css("--outline"), weight: 2.5, fillColor: css("--outline"), fillOpacity: 0.06, interactive: false });
    addrLayer = L.layerGroup([
      ringLayer,
      L.marker([center.lat, center.lon], {
        draggable: true, keyboard: false, title: "Drag to move the location",
        icon: L.divIcon({ className: "pin", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] }),
      }).on("dragend", (e) => { const p = e.target.getLatLng(); dropPin(p.lat, p.lng); }),    // zoom: re-center and re-fit the ring around the new spot
    ]).addTo(map);
  }

  function selectNbhd(n) {
    $("nbhd").value = n;
    $("ward").value = "";
    layerChoice = "points";
    apply();
    zoomToScope();
  }
  function renderMap() { renderLayers(); renderAddress(); }

  function renderLayers() {
    pointLayer.clearLayers();
    if (heatLayer) { map.removeLayer(heatLayer); heatLayer = null; }
    if (wardLayer) { map.removeLayer(wardLayer); wardLayer = null; }
    const pts = filtered.filter((a) => a.lat != null && !a.masked);   // masked offenses count everywhere but are never drawn
    const auto = layerChoice === "auto";
    let mode = auto ? "points" : layerChoice;
    if ((mode === "wards" && !D.wards) || (mode === "nbhds" && !D.nbhdShapes) || (center && (mode === "wards" || mode === "nbhds"))) mode = "points";   // area shading means nothing around one spot
    document.querySelectorAll(".maptools button[data-layer='wards'], .maptools button[data-layer='nbhds']").forEach((b) => { b.hidden = !!center || (b.dataset.layer === "wards" ? !D.wards : !D.nbhdShapes); });
    const shadeAny = [...document.querySelectorAll(".shademenu button")].some((b) => !b.hidden);
    $("shadeWrap").hidden = !shadeAny;
    if (!shadeAny) setShadeMenu(false);
    const heat = mode === "heat";
    document.querySelectorAll(".maptools button[data-layer]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.layer === mode));
    const shaded = mode === "wards" || mode === "nbhds";
    $("shadeBtn").setAttribute("aria-pressed", String(shaded));
    $("shadeBtn").textContent = (shaded ? (mode === "wards" ? "Wards" : "Neighborhoods") : "Shade by area") + " ▾";
    const unmapped = filtered.length - pts.length;
    const period = `${fmtDay(bounds.from)} – ${fmtDay(bounds.to)}`, total = `${filtered.length.toLocaleString()} offenses`;
    $("rangeNote").textContent = `${period} · ${total}${unmapped ? ` (${unmapped} not shown on the map)` : ""}`;      // the badge over the map stays one line
    // in the legend each fact has its own line, so the legend keeps the same shape from view to view (all values here are numbers and dates)
    $("legnote").innerHTML = `<div>${period}</div><div>${total}</div>` + (unmapped ? `<div class="legsub">${unmapped.toLocaleString()} not shown on the map</div>` : "");
    const unmappedTip = unmapped ? "Not shown on the map: withheld for privacy (sensitive offenses) or no usable address. They are still counted. See Methodology." : "";
    $("legnote").title = $("rangeNote").title = unmappedTip;
    $("mapnote").textContent = mode === "wards" || mode === "nbhds" ? `${mode === "wards" ? "Wards are" : "Neighborhoods are"} shaded by offenses per 1,000 residents. Busy shopping and work areas can look high because few people live there. Click ${mode === "wards" ? "a ward" : "a neighborhood"} to zoom in.`
      : cityLimited ? "Showing the last 6 months. Longer periods are available when you choose a ward or a neighborhood." : "";
    $("mapnote").hidden = !$("mapnote").textContent;
    if (mode === "wards" || mode === "nbhds") { renderAreas(mode); return; }
    renderOutlines();
    if (heat) legendForHeat(); else legendForDots();
    if (heat) {
      heatPts = pts;
      heatLayer = L.heatLayer(pts.map((a) => [a.lat, a.lon]), heatOptions()).addTo(map);
      return;
    }
    const groups = new Map();
    for (const a of pts) {
      const k = a.lat.toFixed(4) + "," + a.lon.toFixed(4);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    const ordered = [...groups.values()].map((list) => ({
      list, worst: list.reduce((w, a) => (TYPES.indexOf(a.type) < TYPES.indexOf(w) ? a.type : w), "Other"),
    })).sort((a, b) => TYPES.indexOf(b.worst) - TYPES.indexOf(a.worst));   // worst drawn last, on top
    const surface = css("--surface");
    const other = css("--other-dot");
    for (const g of ordered) {
      const a = g.list[0], radius = 5 + Math.min(10, 2.2 * Math.sqrt(g.list.length - 1));
      const styles = CRIME.dotStyle(g.worst, radius, { surface, fill: typeColor(g.worst), other });
      styles.forEach((st, i) => {
        const m = L.circleMarker([a.lat, a.lon], st).addTo(pointLayer);
        if (i === styles.length - 1) m.on("click", () => { if (!pinMode) openPanel(g.list); });
      });
    }
  }

  function focusRecord(id) {
    const a = D.byId.get(id);
    if (!a || a.lat == null || a.masked) return;
    const key = a.lat.toFixed(4) + "," + a.lon.toFixed(4);
    map.setView([a.lat, a.lon], 17);
    $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    openPanel(filtered.filter((x) => x.lat != null && !x.masked && x.lat.toFixed(4) + "," + x.lon.toFixed(4) === key));
  }

  // Show every offense of one incident, in the month it happened.
  function showIncident(inc, month) {
    resetControls();
    $("q").value = inc;
    when = D.months.some((x) => x.m === month) ? month : DEFAULT_WHEN; panel.set(when);
    apply();
    zoomToMatches();
  }

  function downloadCsv() {
    const q = (v) => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [...filtered].sort((a, b) => b.date - a.date).map((a) =>
      [a.t.replace("T", " "), a.est ? "yes" : "", a.masked ? "(withheld)" : a.addr, a.nbhd, a.district, a.type, a.cat, a.off, a.firearm ? "yes" : "", a.inc, a.masked ? "" : (a.lat ?? ""), a.masked ? "" : (a.lon ?? "")].map(q).join(","));
    const csv = ["when,time_not_recorded,address,neighborhood,police_district,crime_against,nibrs_category,offense,firearm,incident,lat,lon", ...rows].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `stl-crime-${monKey(bounds.from)}-to-${monKey(bounds.to)}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ------------------------------------------------------------ table
  function flags(a) {
    const f = [];
    if (a.firearm) f.push("Firearm");
    if (a.masked) f.push("Location withheld");
    else if (a.lat == null) f.push("Not mapped");
    return f.map((x) => `<span class="flag">${esc(x)}</span>`).join("");
  }

  function detail(a) {
    const n = incCount.get(a.inc) || 1;
    return `<div class="det"><div><h3>${esc(title(a.off))}</h3><ul>
        <li>Category: ${esc(a.cat)} (${esc(a.type)})</li><li>Neighborhood: ${esc(a.nbhd)}</li>
        <li>Police district: ${esc(a.district || "unknown")}</li></ul></div></div>
      <p class="muted" style="margin:8px 0 0">Incident #${esc(a.inc)} · ${n} offense${n > 1 ? "s" : ""} in this incident${
        n > 1 ? ` (<a href="#" class="inc" data-inc="${esc(a.inc)}" data-month="${esc(a.t.slice(0, 7))}">show all</a>)` : ""}${
        a.est ? " · exact time not recorded" : ""}${
        a.masked ? " · location withheld for privacy" : a.lat != null ? ` · <a href="#" class="zoom" data-id="${esc(a.id)}">Show on map</a>` : " · location could not be mapped"}</p>`;
  }

  function sortVal(a, k) {
    return k === "t" ? a.date.getTime() : k === "loc" ? a.loc : k === "nbhd" ? a.nbhd : a.cat;
  }

  function renderTable() {
    const rows = [...filtered].sort((a, b) => {
      const x = sortVal(a, sortKey), y = sortVal(b, sortKey);
      return (x < y ? -1 : x > y ? 1 : 0) * sortDir || b.date - a.date;
    });
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    page = Math.min(page, pages - 1);
    $("count").textContent = `${filtered.length.toLocaleString()} offenses`;
    $("page").textContent = `Page ${page + 1} of ${pages}`;
    $("prev").disabled = page === 0;
    $("next").disabled = page >= pages - 1;
    $("tbl").querySelector("tbody").innerHTML = rows.slice(page * PAGE, page * PAGE + PAGE).map((a) => {
      const row = `<tr class="row" data-id="${esc(a.id)}">
        <td>${esc(fmtDate(a))}${a.est ? ' <span class="muted" title="Exact time not recorded">*</span>' : ""}</td>
        <td>${esc(a.loc) || '<span class="muted">Unknown</span>'}</td>
        <td>${esc(a.nbhd)}</td>
        <td><span class="sev"><i style="background:${typeColor(a.type)}"></i>${esc(a.cat)}</span></td>
        <td>${flags(a)}</td></tr>`;
      return open.has(a.id) ? row + `<tr class="detail"><td colspan="5">${detail(a)}</td></tr>` : row;
    }).join("");
    document.querySelectorAll("th[data-sort]").forEach((th) =>
      th.setAttribute("aria-sort", th.dataset.sort === sortKey ? (sortDir > 0 ? "ascending" : "descending") : "none"));
  }

  // the line under the totals about arrest-only offenses (WHAT.groupBNote says when it shows)
  const renderGbNote = () => WHATPANEL.note($("gbnote"), whatValue(), { groupB: CRIME.groupBOn(), hasB: D.groupBCats.length > 0 }, () => whatPanel && whatPanel.open());
  function renderAll() { renderTiles(); renderGbNote(); renderMap(); renderTable(); }

  // ------------------------------------------------------------ wiring
  function wire() {
    let t;
    $("q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { apply(); if ($("q").value.trim()) zoomToMatches(); else zoomToScope(); }, 200); });
    // the ward and neighborhood menus choose one area: picking one clears the other, then zoom to it.
    // These must be registered BEFORE the apply listeners below so the filter sees only one area.
    $("ward").addEventListener("change", () => { if ($("ward").value) { $("nbhd").value = ""; clearAddress(); } zoomToScope(); });
    $("nbhd").addEventListener("change", () => { if ($("nbhd").value) { $("ward").value = ""; clearAddress(); } zoomToScope(); });
    for (const id of ["ward", "cats", "nbhd", "radius", "fa"]) $(id).addEventListener("change", apply);
    $("reset").addEventListener("click", () => { resetControls(); apply(); zoomToScope(); if (CRIME.groupBOn()) CRIME.setGroupB(false); });      // back to how the page opens, arrest-only off too (that reloads)
    $("prev").addEventListener("click", () => { page--; renderTable(); });
    $("next").addEventListener("click", () => { page++; renderTable(); });
    document.querySelectorAll("th[data-sort]").forEach((th) => th.addEventListener("click", () => {
      const k = th.dataset.sort;
      sortDir = k === sortKey ? -sortDir : (k === "t" ? -1 : 1);
      sortKey = k;
      renderTable();
    }));
    $("tbl").addEventListener("click", (e) => {
      const z = e.target.closest("a.zoom");
      if (z) { e.preventDefault(); focusRecord(z.dataset.id); return; }
      const inc = e.target.closest("a.inc");
      if (inc) { e.preventDefault(); showIncident(inc.dataset.inc, inc.dataset.month); return; }
      const tr = e.target.closest("tr.row");
      if (!tr) return;
      open.has(tr.dataset.id) ? open.delete(tr.dataset.id) : open.add(tr.dataset.id);
      renderTable();
    });
    $("radius").addEventListener("change", () => { if (center) zoomToScope(); });   // runs after apply, so the new radius is in use
    // while the slider is being dragged, show the new distance and resize the ring right away; the counts follow when it is released
    $("radius").addEventListener("input", () => {
      syncRadiusUI();
      if (ringLayer) ringLayer.setRadius(RADIUS.snap($("radius").value) * METERS_PER_MILE);
    });
    $("addrForm").addEventListener("submit", searchAddress);
    $("addrClear").addEventListener("click", () => { clearAddress(); apply(); zoomToScope(); });
    $("reportBtn").textContent = SUMMARY_LABEL;
    $("reportBtn").addEventListener("click", openReport);
    $("pinBtn").addEventListener("click", () => setPinMode(!pinMode));
    $("locBtn").addEventListener("click", useMyLocation);
    if (!navigator.geolocation) $("locBtn").hidden = true;
    $("pClose").addEventListener("click", closePanel);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (pinMode) setPinMode(false); closePanel(); } });
    $("panel").addEventListener("click", (e) => {
      const inc = e.target.closest("a.inc");
      if (inc) { e.preventDefault(); showIncident(inc.dataset.inc, inc.dataset.month); return; }
      if (e.target.closest("a.back")) { e.preventDefault(); openReport(); return; }
      const area = e.target.closest("a[data-ward], a[data-nbhd]");           // "Located in Ward 6 · Dutchtown": leave the spot, view that area
      if (area) {
        e.preventDefault();
        clearAddress();
        if (area.dataset.ward) selectWard(area.dataset.ward); else selectNbhd(area.dataset.nbhd);
        return;
      }
      const ad = e.target.closest("a.addr");
      if (ad) { e.preventDefault(); $("q").value = ad.dataset.addr; apply(); }
    });
    $("listBtn").addEventListener("click", () => {
      const sec = $("listwrap"), show = sec.hidden;
      sec.hidden = !show;
      $("listBtn").setAttribute("aria-expanded", String(show));
      $("listBtn").textContent = show ? "Hide list" : "List";
      if (show) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    $("csvBtn").addEventListener("click", downloadCsv);
  }

  async function main() {
    D = await CRIME.load();
    D.records.forEach((a) => incCount.set(a.inc, (incCount.get(a.inc) || 0) + 1));

    $("nbhd").innerHTML = '<option value="">Any neighborhood</option>' + D.nbhds.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");

    $("sub").textContent = CRIME.dataNote(D.months);

    if (D.wards) {
      D.wards.features.forEach((ft) => wardFeatures.set(String(ft.properties.ward), ft));
      const nums = [...wardFeatures.keys()].sort((x, y) => x - y);
      $("ward").innerHTML = '<option value="">Any ward</option>' + nums.map((w) => `<option value="${w}">Ward ${w}</option>`).join("");
    } else {
      document.querySelector('.maptools button[data-layer="wards"]').hidden = true;
    }
    if (D.nbhdShapes) D.nbhdShapes.features.forEach((ft) => nbhdFeatures.set(ft.properties.name, ft));
    // which neighborhoods lie (mostly) in each ward, from where their offenses were reported
    const wn = new Map(), total = new Map();
    for (const a of D.records) if (a.ward && a.nbhd) {
      const m = wn.get(a.ward) || new Map(); m.set(a.nbhd, (m.get(a.nbhd) || 0) + 1); wn.set(a.ward, m);
      total.set(a.nbhd, (total.get(a.nbhd) || 0) + 1);
    }
    // a neighborhood belongs to a ward if at least 10% of its offenses fall there (ignores stray geocoding)
    wn.forEach((m, w) => wardNbhds.set(w, new Set([...m].filter(([n, c]) => c >= 5 && c / total.get(n) >= 0.1).map(([n]) => n))));

    buildWherePanel();
    buildWhatPanel();
    buildWhenPanel();
    readHash();
    initMap();
    wire();
    apply();
    zoomToScope();
  }

  main().catch((e) => { $("sub").textContent = "Could not load data: " + e.message + " (open the page through a local web server, not by double-clicking the file)."; });
})();
