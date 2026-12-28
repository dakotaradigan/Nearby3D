/* The example app's home page: a clay map of the world, and the building that you pick on it. It uses only the package's public functions. */
import { createClayMap, createClayPlace, findLandmarks, findPlaces, findTowns, LANDMARKS, prepareClay, prepareClayMap, SIGNS, VERSION } from "./lib/clay/index.js";
import { annankatu24, dicksDriveIn, goldenGateBridge, helsinginPystygrilli, helsinkiCathedral, pikePlaceMarket, smithTower, spaceNeedle, statueOfLiberty } from "./lib/clay/places.js";
import { drawFront, FRONTS, FRONT_PARTS } from "./clay-fronts.js";
import { createLocationTracker, isLocationSupported } from "./lib/location.js";

const READY = [
  [spaceNeedle, "space-needle", "Seattle"],
  [goldenGateBridge, "golden-gate-bridge", "San Francisco"],
  [statueOfLiberty, "statue-of-liberty", "New York"],
  [helsinkiCathedral, "helsinki-cathedral", "Helsinki"],
  [pikePlaceMarket, "pike-place-market", "Seattle"],
  [annankatu24, "annankatu-24", "Helsinki"],
  [smithTower, "smith-tower", "Seattle"],
  [helsinginPystygrilli, "helsingin-pystygrilli", "Helsinki"],
  [dicksDriveIn, "dicks-drive-in", "Seattle"],
];

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
const draw = (tag, attributes, ...kids) => { const node = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v); node.append(...kids); return node; };
function sign(kind) {
  const [color, lines] = SIGNS[kind], picture = draw("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", class: "sign" }, draw("path", { d: lines }));
  picture.style.setProperty("--c", color);
  return picture;
}
/** A shop or another place in a building: its sign, its name and what it is. */
const tag = (kind, shop, props) => el(kind, { className: "tag", ...props }, sign(shop.sign), el("b", { textContent: shop.name }), el("span", { textContent: shop.kind }));

// ---------- real shapes, a test ----------
// With ?scan in its address, the page reads the real shape of a building from the public laser surveys of the USA. See docs/clay.md.
const SCAN = new URL(window.location.href).searchParams.has("scan");
let laser = null; // what the reader of scans said last about the place on the table: { status, message, reason, detail }
/** A measured shape stays on this device, so a building is read only once. The newest 30 are kept. */
const kept = (() => {
  let open;
  const scans = async mode => (await (open ||= new Promise((ok, no) => {
    const asking = indexedDB.open("nearby3d-scans", 1);
    asking.onupgradeneeded = () => asking.result.createObjectStore("scans").createIndex("at", "at");
    asking.onsuccess = () => ok(asking.result);
    asking.onerror = asking.onblocked = () => no(asking.error);
  }))).transaction("scans", mode).objectStore("scans");
  const done = asking => new Promise((ok, no) => { asking.onsuccess = () => ok(asking.result); asking.onerror = () => no(asking.error); });
  return {
    get: async id => done((await scans("readonly")).get(id)),
    async set(id, value) {
      const all = await scans("readwrite");
      await done(all.put(value, id));
      let extra = await done(all.count()) - 30;
      // the oldest go first
      if (extra > 0) all.index("at").openKeyCursor().onsuccess = ({ target: { result: next } }) => { if (next && extra-- > 0) { all.delete(next.primaryKey); next.continue(); } };
    },
  };
})();

// ---------- the clay ----------
let view, shown = null; // shown: { about, own, title, look, words }
let asked = null; // what the person wanted last: the arguments of show()
let starting = null; // stops the first place while it is still being molded

/** Put a place on the table. `about` is the line below its name. */
async function show(options, { about, own = null, title, key = "" }) {
  asked = [options, { about, own, title, key }];
  for (const node of $("picks").children) node.setAttribute("aria-pressed", String(node.dataset.key === key));
  $("name").textContent = title || options.name || options.place?.name || "Your building";
  $("line").textContent = "Molding the clay.";
  $("hint").className = "";
  $("shops").hidden = true;
  document.body.className = "molding";
  $("credit").replaceChildren();
  laser = null;
  try {
    if (view) await view.show(options);
    else {
      // a quick person picks a building before the first place is ready. Without this, the new model would lie below the old one, out of sight
      starting?.abort();
      const { signal } = starting = new AbortController();
      view = await createClayPlace({ container: "#view", zoom: true, credit: false, margin: clayMargin(), scan: SCAN && kept, onState, signal, ...options });
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    if (error.code === "webgl") return stop(error);
    if (view?.current && shown) label(); // the last place is still on the table
    $("line").textContent = error.message;
    return;
  }
  shown = { about, own, title, look: options.look || {} };
  photo = null;
  label();
}
function onState({ status, message, error, reason, detail }) {
  if (error?.code === "webgl") stop(error);
  // A place waits for its laser scan and is then molded one time. The line under the name says how far the reader is
  if (SCAN && document.body.className === "molding" && /^(molding|measuring)$/.test(status)) $("line").textContent = status === "measuring" ? message : "Molding the clay.";
  if (/measur/.test(status)) {
    laser = { status, message, reason, detail: detail ?? laser?.detail };
    // a scan that came too late for the clay on the table: the line says so
    if (status === "not-measured" && shown && view?.current && !document.body.className) label();
    return;
  }
  if (status !== "ready") return;
  if (!map) prepareClayMap(); // the next step is probably "Make my building"
  if (document.body.className === "stopped") label();
  $("hint").className = "on";
}
/** The clay can't be drawn. Say so, and never leave another name or picture on the page. */
function stop({ message }) {
  $("name").textContent = "The clay did not show";
  $("line").textContent = message;
  $("shops").hidden = $("fixer").hidden = true;
  $("foot").hidden = false;
  document.body.className = "stopped";
}
/** Before the page loads again: keep what the person asked for last, so the same place comes back. */
function keep() {
  const [options, about] = asked, look = shown?.own === about.own && shown.look;
  try { sessionStorage.setItem("clay-again", JSON.stringify([look && Object.keys(look).length ? { ...options, look } : options, about])); } catch { /* no storage: the page starts with the first place */ }
}
$("reload").onclick = () => { keep(); window.location.reload(); };
/** What is real about a bridge, in one line. "What is real?" has the rest. */
function aboutBridge({ guessed, published = [] }, painted) {
  const has = (facts, what) => facts.some(fact => fact.startsWith(what)), kind = "What kind of bridge", color = "The color";
  return `The map gave the place${has([...guessed, ...published], kind) ? "" : " and the kind of bridge"}. The color ${painted ? "comes from you" : has(guessed, color) ? "is a guess" : has(published, color) ? "comes from published facts" : "comes from the map"}.`;
}
function label() {
  const { current } = view, guessed = current.facts.guessed.some(fact => /colors/i.test(fact));
  const { form } = current.place;
  const colors = shown.look.wall?.color ? "The colors come from you." : guessed ? "The colors are a guess." : "The colors come from the map.";
  const from = form ? form.sight === "bridge" ? aboutBridge(current.facts, shown.look.wall?.color) : "Shaped by hand, and put in its real place on the map."
    : current.facts.measured?.length ? `A laser from an airplane measured the shape. ${colors}`
    : !current.mapped ? `The map gave the shape and the place. ${shown.look.wall?.color ? "You gave the colors. The windows" : "The colors, windows"} and doors are a guess that you can fix.`
    : shown.look.wall?.color || guessed ? `The shape comes from the map. ${colors}` : "The shape and the colors come from the map.";
  // A scan that was too slow for this model: the line says so and no more, because a person can make the building again. Every other
  // reason why a building kept the shape of the map is in "What is real?". So the line stays as short as on the page without scans:
  // a long one leaves less room for the clay
  const reading = laser?.status === "not-measured" && /^(slow|late)$/.test(laser.reason) ? laser.message : from;
  $("name").textContent = shown.title || current.place.address || current.place.name || "Your building";
  $("line").textContent = shown.about || reading;
  const shops = [...current.shops].sort((a, b) => (b.name === shown.title) - (a.name === shown.title)), more = shops.length - 8;
  $("shops").hidden = !shops.length;
  $("shops").replaceChildren(...shops.slice(0, more > 1 ? 8 : 9).map(shop => tag("div", shop, { role: "listitem" })), ...(more > 1 ? [el("button", { type: "button", className: "tag", textContent: `${more} more`, onclick: () => $("real").click() })] : []));
  document.body.className = "";
  $("wrong").hidden = !shown.own || !!form; // the look of a building does not fit a bridge or a statue
  $("mine").classList.toggle("main", !shown.own);
  $("mine").textContent = shown.own ? "Make another place" : "Make a place near me";
  $("wrong").classList.toggle("main", !Object.keys(shown.look).length); // the next step, until a person takes it
  $("credit").replaceChildren(...current.credit.flatMap(({ text, url }, i) => [i ? ", " : "", el("a", { href: url, textContent: text.replace(" contributors", "") })]));
}

$("picks").append(...READY.map(([place, picture, city]) => {
  const node = el("button", { type: "button", className: "pick", onclick: () => show({ place }, { about: `${city}. One of nine ready-made places.`, key: picture }) },
    el("img", { src: `./places/${picture}.webp`, alt: "", width: 60, height: 60 }));
  node.dataset.key = picture;
  node.setAttribute("aria-label", `${place.name}, ${city}`);
  return node;
}));

// The clay and the map fill the window. They keep clear of the words and buttons that lie over them.
const box = id => $(id).getBoundingClientRect();
const clayMargin = () => {
  const side = !$("fixer").hidden && innerWidth >= 980;
  return { top: box("title").bottom, bottom: side ? 20 : innerHeight - box($("fixer").hidden ? "foot" : "fix").top, right: side ? 364 : 0 };
};
const mapMargin = () => {
  const wide = innerWidth >= 980, over = wide ? ["zoom", "asking"] : ["zoom"];
  return { top: wide ? 0 : box("asking").bottom, bottom: innerHeight - box("findfoot").top, left: wide ? 424 : 0, avoid: over.map(id => { const { left, top, right, bottom } = box(id); return [left, top, right, bottom]; }) };
};
const layout = () => { if ($("find").hidden) view?.setMargin(clayMargin()); else map?.setMargin(mapMargin()); };
const sizes = new ResizeObserver(layout);
for (const id of ["title", "foot", "fixer", "asking", "findfoot"]) sizes.observe($(id));
addEventListener("resize", layout);

// ---------- the map ----------
let map = null, spot = null;
async function openMap() {
  $("find").hidden = false;
  $("clay").hidden = true;
  if (!map) try {
    map = await createClayMap({ container: "#street", credit: false, margin: mapMargin(), onState: onMap });
  } catch (error) {
    console.error(error);
    $("askline").textContent = "The map did not open. Load the page again.";
    return;
  }
  layout();
}
function closeMap() {
  $("find").hidden = true;
  $("clay").hidden = false;
  layout();
}
function onMap({ status, message, position, buildings, chosen, shop }) {
  spot = { position, buildings, chosen, shop };
  $("askline").textContent = message;
  if (status === "error" && buildings.length) return;
  const found = status === "found", first = found && $("card").hidden;
  // a visit to a famous landmark far away says nothing about where a person looks for an address
  if (found && !LANDMARKS.some(({ latitude, longitude }) => latitude === position.latitude && longitude === position.longitude)) remember(position);
  $("card").hidden = !found;
  $("start").hidden = $("search").hidden = found;
  $("ask").textContent = found ? "Found it" : "Where are you?";
  if (found) drawChoices();
  // most people say yes, so mold it while they look at the card. With ?scan a place waits for its scan first
  if (found && !SCAN && !navigator.connection?.saveData) prepareClay(wanted(spot));
  if (first) $("is").focus({ preventScroll: true });
}
/** What "Yes, make it in clay" asks for. An address is only the title: the maker puts no more than the number on the base of a home. */
const wanted = ({ position, chosen, shop }) => ({ ...position, building: chosen.id, name: shop?.name || chosen.name || undefined });
const STAR = "M12 1.5 15.1 8.6 22.8 9.3 17 14.4 18.7 22 12 18 5.3 22 7 14.4 1.2 9.3 8.9 8.6Z";
/** What people call a building: the shop that was tapped, its own name, or its address. */
const nameOf = ({ name, address }, tapped) => tapped?.name || name || address || "";
function drawChoices() {
  const { buildings, chosen, shop } = spot, held = [...$("card").querySelectorAll("#who button, #tags button")].indexOf(document.activeElement);
  $("who").replaceChildren(...buildings.map((building, i) => {
    const { id, distance, outline, shops, sight } = building, name = nameOf(building, building === chosen && shop), kinds = [...new Set(shops?.map(s => s.sign))].slice(0, shops?.length > 3 ? 2 : 3);
    const node = el("button", { type: "button", onclick: () => map.choose(id) }, plan(outline, sight), `${i + 1}. ${name || (i ? "Next one" : "Closest")}`,
      el("span", { textContent: distance < 1 ? (sight ? "You are at it" : "You are in it") : `${distance} m away` }));
    if (kinds.length) node.append(el("span", { className: "kinds", ariaLabel: `${shops.length} inside` }, ...kinds.map(sign), shops.length > kinds.length ? `+${shops.length - kinds.length}` : ""));
    node.setAttribute("aria-pressed", String(building === chosen));
    return node;
  }));
  const { shops } = chosen, list = shop ? [shop, ...(shops || []).filter(({ id }) => id !== shop.id)] : shops || [];
  $("insideline").textContent = chosen.sight ? "" : list.length ? "What is in it? Tap one to use its name."
    : shops ? "The map shows no shops in it." : shops === null ? "The list of shops did not load." : "Looking for shops inside.";
  $("tags").hidden = !list.length;
  $("tags").replaceChildren(...list.slice(0, 40).map(item => {
    const mine = item.id === shop?.id, node = tag("button", item, { type: "button", onclick: () => map.choose(chosen.id, mine ? undefined : item.id) });
    node.setAttribute("aria-pressed", String(mine));
    return node;
  }));
  if (held >= 0) $("card").querySelectorAll("#who button, #tags button")[held < buildings.length ? held : buildings.length]?.focus({ preventScroll: true });
}
/** The outline of a building, as a small picture. A bridge is so long and thin that its line needs some weight, and a landmark such as a statue has no outline: it gets the star of the map. */
function plan(outline, sight) {
  if (sight && sight !== "bridge") return draw("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, draw("path", { d: STAR }));
  const points = outline.flatMap(polygon => polygon[0]), low = [0, 1].map(k => Math.min(...points.map(p => p[k]))), high = [0, 1].map(k => Math.max(...points.map(p => p[k])));
  const size = Math.max(high[0] - low[0], high[1] - low[1]) * 1.1 || 1, middle = [0, 1].map(k => (low[k] + high[k]) / 2);
  return draw("svg", { viewBox: "-.5 -.5 1 1", "aria-hidden": "true", class: sight === "bridge" ? "long" : "" }, draw("path", { "fill-rule": "evenodd", d: outline.flat().map(ring => `M${ring.map(([x, y]) => `${((x - middle[0]) / size).toFixed(3)} ${((middle[1] - y) / size).toFixed(3)}`).join("L")}Z`).join("") }));
}
function reset() {
  map?.clear();
  $("card").hidden = true;
  $("start").hidden = $("search").hidden = false;
  $("ask").textContent = "Where are you?";
  $("askline").textContent = "Use your location, type a place, or tap the map. A star is a famous landmark.";
}

const location = createLocationTracker({
  onLocation(position) { $("gps").disabled = false; map.stand(position); },
  onError({ code, message }) {
    $("gps").disabled = false;
    $("askline").textContent = code === 1 || code === "blocked" ? "This page may not see your location. Type your address, or tap the map." : `${message}`;
  },
});
$("gps").hidden = !isLocationSupported();
$("gps").onclick = () => { if (!map) return; $("gps").disabled = true; $("askline").textContent = "Finding you."; location.locate(); };

// Suggestions come while a person types. Towns come from the page's own list, and an address near the middle of the map from the
// open address list. For anything else the words go to a search service. See findPlaces in docs/clay.md.
let typed = 0, looking = null;
/** The token for addresses from Mapbox. The site gets it when it is published (scripts/build-site.mjs), so it is not in the repository. */
const mapbox = document.querySelector("meta[name=mapbox-token]")?.content || undefined;
$("mapbox").hidden = $("mapboxline").hidden = !mapbox;
const option = (name, about, onclick, props) => el("button", { type: "button", onclick, ...props }, name, about && el("span", { textContent: about }));
const placeOption = place => option(place.name, place.area, () => visit(place), { className: "look" });
/** Where to look first: the middle of the map or, when it shows half a country, the last spot that a person chose. */
function closeBy() {
  const view = map?.view;
  if (view?.across < 60000) return { latitude: view.latitude, longitude: view.longitude };
  try { return JSON.parse(localStorage.getItem("nearby3d-near")) || {}; } catch { return {}; }
}
/** Keep the rough area of a spot, about 1 km, on this device. */
function remember({ latitude, longitude }) {
  try { localStorage.setItem("nearby3d-near", JSON.stringify({ latitude: +latitude.toFixed(2), longitude: +longitude.toFixed(2) })); } catch { /* no storage: the map tells */ }
}
function stopLooking() {
  looking?.abort();
  looking = new AbortController();
  return [++typed, looking.signal];
}
async function search() {
  const [mine, signal] = stopLooking(), text = $("town").value.trim();
  $("towns").hidden = !text;
  if (!text) return $("towns").replaceChildren();
  // no answer is no trouble yet: a person is still typing, and "Look up" explains what is wrong
  const finding = findPlaces(text, { ...closeBy(), limit: 5, mapbox, typing: true, signal }).catch(() => []);
  const list = await findTowns(text, { limit: 4 });
  if (mine !== typed) return;
  const towns = list.map(town => option(town.name, `, ${town.state ? `${town.state}, ` : ""}${town.country}`, () => visit({ kind: "town", ...town })));
  const landmarks = findLandmarks(text), famous = landmarks.map(place => option(place.name, `, ${place.area}`, () => visit(place)));
  const more = option(`Look up “${text}”`, "Search everywhere for it.", () => lookUp(text), { className: "look" });
  // the last suggestions stay until the new ones are here, so the list does not jump under a finger
  const old = [...$("towns").querySelectorAll(".guess")];
  // "Seattle" is first of all a town, and only then the start of "Seattle Great Wheel"
  const [first, then] = [false, true].map(late => famous.filter((_, i) => late === landmarks[i].area.toLowerCase().startsWith(text.toLowerCase())));
  const fill = guesses => $("towns").replaceChildren(...first, ...(/\d/.test(text) ? [...guesses, ...towns] : [...towns, ...then, ...guesses]), more);
  for (const node of old) node.dataset.old = "";
  fill(old);
  const places = await finding;
  if (mine !== typed) return;
  const known = new Set(list.map(({ name }) => name)), stars = new Set(landmarks.map(({ name }) => name));
  fill(places.filter(({ kind, name }) => !stars.has(name) && (kind !== "town" || !known.has(name))).map(place => { const node = placeOption(place); node.classList.add("guess"); return node; }));
}
/** Get ready while the keyboard opens: the addresses close by, and the way to the search services. */
function warmUp() {
  findPlaces("0", { ...closeBy(), typing: true }).catch(() => {});
  if (document.querySelector("link[rel=preconnect]")) return;
  for (const href of ["https://photon.komoot.io", ...(mapbox ? ["https://api.mapbox.com"] : [])]) document.head.append(el("link", { rel: "preconnect", href, crossOrigin: "anonymous" }));
}
/** Search for the whole text, when a person taps "Look up" or presses Enter. */
async function lookUp(text) {
  const [mine, signal] = stopLooking();
  $("towns").replaceChildren(el("p", { textContent: "Looking it up." }));
  let list, trouble;
  try { list = await findPlaces(text, { ...closeBy(), limit: 5, mapbox, signal }); }
  catch (error) { if (mine !== typed) return; trouble = error.message; }
  if (mine !== typed) return;
  if (list?.length) $("towns").replaceChildren(...list.map(placeOption));
  else $("towns").replaceChildren(el("p", { textContent: trouble || "Nothing found. Add the town to it, or type only the town and find it on the map." }));
}
function visit(place) {
  stopLooking();
  $("town").value = "";
  $("town").blur();
  $("towns").replaceChildren();
  $("towns").hidden = true;
  if (/town|street/.test(place.kind)) {
    map?.go({ ...place, across: place.kind === "town" ? 1600 : 500 });
    $("askline").textContent = `${place.name}. Tap the place that you want.`;
  } else map?.stand(place);
}
$("town").oninput = search;
$("town").onfocus = warmUp;
$("town").onkeydown = event => {
  const first = $("towns").querySelector("button");
  // a suggestion for an earlier text is not what Enter asks for
  if (event.key === "Enter" && first) { if ("old" in first.dataset) lookUp($("town").value.trim()); else first.click(); }
  if (event.key === "Escape") { $("town").value = ""; search(); }
};

$("mine").onclick = openMap;
$("back").onclick = () => { closeMap(); $("mine").focus(); renew(); };
$("again").onclick = reset;
$("in").onclick = () => map?.zoom(2);
$("out").onclick = () => map?.zoom(1 / 2);
$("globe").onclick = () => { reset(); map?.goHome(); };
$("take").onclick = () => {
  const { chosen, shop } = spot, options = wanted(spot);
  closeMap();
  reset();
  show(options, { own: chosen.id, title: nameOf(chosen, shop) });
  renew(); // a newer page molds it instead, if there is one
};

// ---------- fix the look ----------
const WALLS = ["#a34a3a", "#d9b36a", "#f2ead9", "#8fa7a0", "#5c6470", "#33231d", "#6f8a4e", "#86a9c4", "#dd8f78"];
const ROOFS = ["#54505a", "#8a5a4a", "#a79f98", "#4f6b57", "#b5533c", "#3f3a3a"];
const DOORS = ["#b3262b", "#2c6e6a", "#4d5f94", "#4a332a", "#ffffff", "#e8a838"];
const KINDS = { house: "House", apartments: "Apartments", shop: "Shop", office: "Office", public: "School or public", church: "Church", industrial: "Warehouse" };
/** The garage doors, as they stand in the lowest row of the front: "G d 1w" is a double garage left of the door. */
const garageOf = look => {
  const row = (look.front?.[0] || "").split(" "), at = row.findIndex(part => /^g$/i.test(part));
  return at < 0 ? "none" : `${row[at]} ${at > row.findIndex(part => /^d$/i.test(part)) ? "right" : "left"}`;
};
const withGarage = (look, choice) => {
  const row = (look.front?.[0] || "d").split(" ").filter(part => !/^g$/i.test(part)), door = row.findIndex(part => /^d$/i.test(part)), beside = row.slice(door + 1);
  const [size, side] = choice.split(" "), windows = beside.length ? beside : ["1w"];
  const lowest = !side ? [...windows, "d", ...windows] : side === "left" ? [size, "d", ...beside] : [...beside, "d", size];
  return { front: [lowest.join(" "), look.front?.[1] || "3w"] };
};
const home = look => look.type === "house", door = look => !look.front?.length || /[dD]/.test(look.front[0]), two = look => home(look) && look.wall?.base;
// [title, choices, how the building is now, what a choice changes, does it change the shape?, for which buildings?]
const SETS = [
  ["What is it?", KINDS, look => look.type, type => ({ type }), true],
  ["Walls", WALLS, look => look.wall?.color, color => ({ wall: { color } })],
  ["Wall colors", { one: "One", two: "Two, up and down" }, look => look.wall?.base ? "two" : "one", choice => ({ wall: { base: choice === "two" ? { floors: 1, color: "#b9b0a4" } : undefined } }), true, home],
  ["Lower walls", WALLS, look => look.wall?.base?.color, (color, look) => ({ wall: { base: { ...look.wall.base, color } } }), true, two],
  ["Roof color", ROOFS, look => look.roof?.color, color => ({ roof: { color } })],
  ["Front door", DOORS, look => look.door?.color, color => ({ door: { color } }), false, door],
  ["Garage", { none: "None", "g left": "Small, left", "g right": "Small, right", "G left": "Large, left", "G right": "Large, right" }, garageOf, (choice, look) => withGarage(look, choice), true, home],
  ["Windows upstairs", [2, 3, 4, 5, 6], look => look.bays?.length ? undefined : panes(look.front?.[1]), count => ({ front: [view.current.look.front?.[0] || "w d w", `${count}w`], bays: [] }), true, look => home(look) && look.floors > 1],
  ["Roof shape", { flat: "Flat", gable: "Pointed", hip: "Four slopes", gambrel: "Barn", mansard: "Steep sides", shed: "One slope" }, look => look.roof?.form, form => ({ roof: { form } }), true],
  ["Floors", [1, 2, 3, 4, 5, 6, 8, 12], look => Math.round(look.floors), floors => ({ floors }), true],
  ["Porch", { none: "None", portico: "Over the door", full: "Whole front" }, look => look.porch?.kind || "none", kind => ({ porch: { kind, columns: kind === "full" ? 4 : 2, width: kind === "full" ? 1 : .36, color: "#fbf1df" } }), true],
];
/** How many windows a row such as "2w ww" has. */
const panes = (row = "") => row.split(" ").reduce((sum, part) => { const [, times, kind] = part.match(/^(\d*)(\D*)$/) || []; return sum + (/^[wasW]/.test(kind) ? (+times || 1) * (/^[wa]/.test(kind) ? kind.length : 1) : 0); }, 0);
/** Take over a choice, and mold again. */
function apply(next) {
  const own = shown.look;
  if (next.type) for (const key of FRONT_PARTS) delete own[key]; // these belong to the other kind of building
  for (const key in next) own[key] = typeof next[key] === "object" && !Array.isArray(next[key]) ? { ...own[key], ...next[key] } : next[key];
  rework();
}
// ---------- the front of a home ----------
/** Pictures of house fronts, in the colors of this home. */
function drawFronts() {
  const { look, mapped } = view.current, list = $("frontlist"), held = [...list.children].indexOf(document.activeElement), from = list.scrollLeft;
  $("fronts").hidden = mapped || !home(look);
  if ($("fronts").hidden) return;
  const { wall = {}, roof = {}, door = {}, trim = "#fbf1df" } = look, colors = { wall: wall.color, roof: roof.color, edge: trim, post: trim, door: door.color || "#8c3f35", garage: door.garage || trim };
  for (const [kind, color] of Object.entries(colors)) list.style.setProperty(`--${kind}`, color);
  list.replaceChildren(...Object.entries(FRONTS).map(([name, front]) => {
    const node = el("button", { type: "button", onclick: () => pickFront(name) }, draw("svg", { viewBox: "0 0 60 48", "aria-hidden": "true" },
      ...drawFront(shown.flip ? flipped(front) : front).map(([kind, points]) => draw("path", { class: kind, d: `M${points.map(point => point.map(v => +v.toFixed(1)).join(" ")).join("L")}Z` }))));
    node.setAttribute("aria-label", name);
    node.setAttribute("aria-pressed", String(name === shown.front));
    return node;
  }));
  list.scrollLeft = from;
  if (held >= 0) list.children[held].focus({ preventScroll: true });
}
const flipped = look => ({ ...look, front: look.front?.map(row => row.split(" ").reverse().join(" ")), gables: look.gables?.map(part => ({ ...part, at: 1 - part.at })), bays: look.bays?.map(part => ({ ...part, at: 1 - part.at })) });
function pickFront(name) {
  const own = shown.look, { roof, ...front } = shown.flip ? flipped(FRONTS[name]) : FRONTS[name];
  for (const key of FRONT_PARTS) delete own[key];
  shown.front = name;
  apply({ ...front, roof });
  drawFronts();
}
$("flip").onclick = () => {
  shown.flip = !shown.flip;
  if (shown.front) return pickFront(shown.front);
  const { front, gables, bays } = flipped(view.current.look);
  apply({ front, ...(gables && { gables }), ...(bays && { bays }) });
  drawFronts();
};
function drawSets() {
  const { look, mapped } = view.current, own = shown.look;
  $("sets").replaceChildren(...SETS.filter(([, , , , shape, fits]) => (!shape || !mapped) && (mapped || !fits || fits(look))).map(([title, list, get, change]) => {
    const colors = typeof list[0] === "string", now = colors && (mapped || get(own)) ? get(own) : get(look), chips = el("div", { className: "chips" });
    const choices = !Array.isArray(list) ? Object.entries(list) : (now === undefined || list.includes(now) ? list : colors ? [now, ...list] : [...list, now].sort((a, b) => a - b)).map(value => [value, value]);
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", title);
    chips.append(...choices.map(([value, text]) => {
      const node = el("button", { type: "button", className: colors ? "c" : "", textContent: colors ? "" : text });
      if (colors) { node.style.setProperty("--c", value); node.setAttribute("aria-label", value); }
      node.setAttribute("aria-pressed", String(value === now));
      node.onclick = () => {
        for (const other of chips.children) other.setAttribute("aria-pressed", String(other === node));
        apply(change(value, view.current.look));
      };
      return node;
    }));
    return el("div", { className: "set" }, el("b", { textContent: title }), chips);
  }));
}
/** Another kind of building has other choices. The finger stays where it is. */
function redraw() {
  const held = [...$("sets").querySelectorAll("button")].indexOf(document.activeElement);
  drawSets();
  drawFronts();
  if (held >= 0) $("sets").querySelectorAll("button")[held]?.focus({ preventScroll: true });
}
let later = 0;
/** The same building with another look. The base and its color stay. */
function rework() {
  clearTimeout(later);
  later = setTimeout(async () => {
    const { place, paper, base } = view.current, { look, words } = shown;
    const kind = () => { const { type, floors, wall } = view.current.look; return `${type} ${floors > 1} ${!!wall?.base}`; }, was = kind();
    try { await view.show({ place, paper, base, look, name: words }); label(); if (kind() !== was) redraw(); }
    catch (error) { if (error.name !== "AbortError") $("line").textContent = error.message; }
  }, 200);
}
// ---------- colors from a photo ----------
// It never leaves the page: the browser draws it, and a tap reads the color under the finger.
const AIMS = [
  ["Walls", "Tap the wall in the photo.", color => ({ wall: { color } })],
  ["Roof", "Tap the roof in the photo.", color => ({ roof: { color } })],
  ["Front door", "Tap the front door in the photo.", color => ({ door: { color } }), door],
  ["Trim", "Tap a window frame or the edge of the roof.", color => ({ trim: color })],
  ["Garage door", "Tap the garage door in the photo.", color => ({ door: { garage: color } }), look => garageOf(look) !== "none"],
  ["Lower walls", "Is the lower wall another color? Then tap it too.", color => ({ wall: { base: { floors: 1, ...view.current.look.wall.base, color } } }), home],
];
let photo = null; // { image, spots: { Walls: { x, y, color } }, aim }
const aims = () => AIMS.filter(([, , , fits]) => !fits || (view.current.mapped ? fits === door : fits(view.current.look)));
function drawPhoto() {
  const canvas = $("photo"), g = canvas.getContext("2d", { willReadFrequently: true });
  $("shot").hidden = !photo;
  $("picktext").textContent = photo ? "Another photo" : "Choose a photo";
  if (!photo) return;
  // the corners are cut here and not in CSS: Chromium can lose the clay behind a scrolled canvas with round corners
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.save();
  g.beginPath();
  g.roundRect(0, 0, canvas.width, canvas.height, canvas.width / canvas.clientWidth * 14 || 0);
  g.clip();
  g.drawImage(photo.image, 0, 0);
  g.restore();
  for (const [name] of aims()) {
    const spot = photo.spots[name];
    if (!spot) continue;
    const r = canvas.width / 34;
    g.beginPath();
    g.arc(spot.x, spot.y, r, 0, 7);
    g.fillStyle = spot.color;
    g.fill();
    g.lineWidth = r / 3;
    g.strokeStyle = "#fff4e2";
    g.stroke();
  }
  const aim = aims().find(([name]) => name === photo.aim) || aims()[0];
  $("aim").textContent = Object.keys(photo.spots).length >= aims().length ? "All done. To change a color, tap its name first." : aim[1];
  $("aims").replaceChildren(...aims().map(([name]) => {
    const node = el("button", { type: "button", onclick: () => { photo.aim = name; drawPhoto(); } }), color = photo.spots[name]?.color;
    if (color) { const dot = el("i"); dot.style.setProperty("--c", color); node.append(dot); }
    node.append(name);
    node.setAttribute("aria-pressed", String(name === aim[0]));
    return node;
  }));
}
/** The color around a point. The middle dots count, not leaves, cracks and glare. Clay stands in soft daylight, so a color from the shade comes up a little. */
function colorAt(x, y) {
  const { image } = photo, r = Math.max(2, Math.round(image.width / 150)), { data } = image.getContext("2d").getImageData(x - r, y - r, r * 2 + 1, r * 2 + 1), dots = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) dots.push([data[i], data[i + 1], data[i + 2]]);
  const middle = dots.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]).slice(dots.length * .3 | 0, Math.ceil(dots.length * .7));
  const color = [0, 1, 2].map(k => middle.reduce((sum, dot) => sum + dot[k], 0) / middle.length), top = Math.max(...color, 12), light = top + 56 * (1 - top / 255) ** 3;
  return `#${color.map(part => Math.round(light * part / top).toString(16).padStart(2, "0")).join("")}`;
}
$("file").onchange = async () => {
  const [file] = $("file").files;
  $("file").value = "";
  if (!file) return;
  try {
    const picture = await createImageBitmap(file), scale = Math.min(1, 1000 / Math.max(picture.width, picture.height)), image = el("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
    image.getContext("2d", { willReadFrequently: true }).drawImage(picture, 0, 0, image.width, image.height);
    picture.close();
    Object.assign($("photo"), { width: image.width, height: image.height });
    photo = { image, spots: {}, aim: "Walls" };
    drawPhoto();
    $("fix").scrollTop += $("shot").getBoundingClientRect().top - $("fix").getBoundingClientRect().top - 12; // only the sheet moves, not the clay
  } catch { $("shot").hidden = false; $("aim").textContent = "This photo did not open. Try another one."; }
};
$("photo").onclick = event => {
  const canvas = $("photo"), x = Math.round(event.offsetX / canvas.clientWidth * canvas.width), y = Math.round(event.offsetY / canvas.clientHeight * canvas.height);
  const list = aims(), aim = list.find(([name]) => name === photo.aim) || list[0], color = colorAt(x, y);
  photo.spots[aim[0]] = { x, y, color };
  photo.aim = (list.find(([name]) => !photo.spots[name]) || aim)[0];
  apply(aim[2](color));
  drawPhoto();
  drawSets();
  drawFronts();
};

$("wrong").onclick = () => {
  drawFronts();
  drawSets();
  $("words").value = shown.words ?? view.current.name;
  $("foot").hidden = true;
  $("fixer").hidden = false;
  drawPhoto(); // it needs the size on the screen
  $("fixh").focus();
  layout();
};
$("done").onclick = () => { $("fixer").hidden = true; $("foot").hidden = false; layout(); $("wrong").focus(); renew(); };
$("words").onchange = () => { shown.words = $("words").value.trim(); rework(); };

// ---------- keep it ----------
function save(file) {
  const link = el("a", { href: URL.createObjectURL(file), download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
// the words on the base, not the title: a picture of a home does not tell the address
const fileName = ending => `${view.current.name.normalize("NFD").replace(/[^\w' -]+/g, "").trim() || "clay place"}.${ending}`;
/** While `run` works, the button waits. */
const working = (id, run) => { $(id).onclick = async () => { $(id).disabled = true; try { await run(); } catch (error) { if (error.name !== "AbortError") $("line").textContent = "That did not work. Try again."; } $(id).disabled = false; }; };
working("picture", async () => {
  const blob = await view.toImage({ width: 1200, height: 1500 }), file = new File([blob], fileName("png"), { type: blob.type });
  // a phone offers its share sheet, a computer saves the file
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file], text: "Map data © OpenStreetMap contributors, Overture Maps" }); }
    catch (error) { if (error.name === "AbortError") return; } // the light took too long for a share sheet, so save it instead
  }
  save(file);
});
working("model", async () => save(new File([await view.toGLB()], fileName("glb"), { type: "model/gltf-binary" })));

$("real").onclick = () => {
  const { facts: { fromMap, guessed, byHand, published = [], measured = [] }, shops } = view.current, inside = shops.map(({ name, kind }) => `${name} (${kind.toLowerCase()})`);
  if (inside.length) inside.push("Shops move, so this list can be out of date.");
  $("laser").hidden = !SCAN;
  $("laserline").textContent = SCAN ? [laser?.status === "not-measured" ? `For this building: ${laser.message}` : "", laser?.detail ? `For a bug report: ${laser.detail}` : ""].filter(Boolean).join(" ") : "";
  $("lists").replaceChildren(...[["Measured by a laser from an airplane", measured], ["From the map", fromMap], ["In this building, from the map", inside], ["From published facts", published], ["Made by hand", byHand], ["Guessed by the clay maker", guessed]].filter(([, list]) => list.length)
    .map(([title, list]) => el("section", {}, el("h3", { textContent: title }), el("ul", {}, ...list.map(textContent => el("li", { textContent }))))));
  $("facts").showModal();
  $("facth").focus();
};
$("close").onclick = () => $("facts").close();
$("facts").onclick = event => { if (event.target === $("facts")) $("facts").close(); };

// ---------- a newer version ----------
// The site names the folder of its version in <base>. A page from the browser's cache, or one that stayed open for days, may be older than the site:
// a phone brings a tab back from its cache without asking the site, and the old folder is still there, so the old page works and nobody notices.
const version = document.querySelector("base")?.getAttribute("href"), build = version?.replace(/\W/g, "");
for (const node of document.querySelectorAll(".version")) node.textContent = `v${VERSION}${SCAN ? " with laser scans" : ""}`; // small, on every screen: a picture of the page tells which code ran
$("built").textContent = `Version ${VERSION}${build ? `, site build ${build}` : ""}.`;
/** In the middle of a search or a change, a person keeps the page that they have. */
const settled = () => $("find").hidden && $("fixer").hidden;
let newer = null;
async function renew() {
  if (!version) return;
  try {
    if (!newer) {
      const page = await (await fetch(window.location.href.split("#")[0], { cache: "no-cache" })).text(), newest = page.match(/<base href="([^"]+)"/)?.[1];
      if (!newest || newest === version) return;
      // if the answer was the old page again, wait ten minutes: some hosts hand out a page that long after it changed
      const [tried, when] = (sessionStorage.getItem("clay-version") || "").split(" ");
      if (tried === newest && Date.now() - when < 6e5) return;
      newer = newest;
    }
    if (!settled()) return; // Back, Done and "Yes, make it in clay" ask again
    sessionStorage.setItem("clay-version", `${newer} ${Date.now()}`);
    if (asked) keep(); // the same place comes back, molded by the newer page
    // a new address, so that no cache can answer with the old page
    const next = new URL(window.location.href);
    next.searchParams.set("v", newer.replace(/\W/g, ""));
    window.location.replace(next.href);
  } catch { /* offline, or no storage: this version works too */ }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) renew(); });
addEventListener("pageshow", event => { if (event.persisted) renew(); });

let again = null; // the place that "Load the page again" brings back
try { again = JSON.parse(sessionStorage.getItem("clay-again")); sessionStorage.removeItem("clay-again"); } catch { /* no storage */ }
if (again) show(...again); else $("picks").firstChild.click();
renew();
