// House numbers: which address belongs to which building, and where a typed address is.
import { homeOf } from './place.js';
import { around, prop, toLatLon, toWorld } from './tiles.js';

const DIRECTION = /^(n|s|e|w|ne|nw|se|sw)$/i;
/** "5TH AVE NE" -> "5th Ave NE". Words that already have small letters stay. */
const readable = (street) =>
  street
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (/^\d+\p{L}+$/u.test(word)) return word.toLowerCase();
      if (DIRECTION.test(word) || word !== word.toUpperCase() || !/\p{L}/u.test(word)) return word;
      return word[0] + word.slice(1).toLowerCase();
    })
    .join(' ');

/** In these countries the number comes first: "12 Main St". Elsewhere it follows: "Rungestraße 12". */
const FIRST = /^(US|CA|AU|NZ|FR|LU|GB|IE)$/;
const written = ({ number, street, country }) => (FIRST.test(country) ? `${number} ${street}` : `${street} ${number}`);

const read = ({ props, geom }) =>
  props.number && props.street
    ? { number: String(props.number).trim(), street: readable(props.street), country: props.country, at: geom[0][0] }
    : null;

/** The address of each building: a map from building id to { number, street, text, country }. The point inside the building, or else the closest one that is closer to no other. */
export async function addresses(source, lat, lon, reach, buildings) {
  const found = new Map(),
    { address = [] } = await around(source, lat, lon, reach, { addresses: ['address'] });
  for (const f of address) {
    const a = read(f),
      home = a && homeOf(a.at, buildings, 15);
    if (!home) continue;
    // inside is best. A building with several numbers takes the one closest to its middle
    const rank = home.distance * 100 + Math.hypot(a.at[0] - home.building.middle[0], a.at[1] - home.building.middle[1]),
      old = found.get(home.building.id);
    if (!old || rank < old.rank) found.set(home.building.id, { ...a, text: written(a), rank });
  }
  for (const [id, { number, street, text, country }] of found) found.set(id, { number, street, text, country });
  return found;
}

// one spelling for the words that people and maps write in two ways
const SHORT = Object.fromEntries(
  `street st,avenue ave,av ave,road rd,lane ln,drive dr,boulevard blvd,court ct,place pl,terrace ter,circle cir,highway hwy,parkway pkwy,square sq,trail trl,
   north n,south s,east e,west w,northeast ne,northwest nw,southeast se,southwest sw,saint st,strasse str,straße str,first 1st,second 2nd,third 3rd,fourth 4th,fifth 5th`
    .split(/,\s*/)
    .map((pair) => pair.split(' ')),
);
const wordsOf = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f.]/g, '')
    .toLowerCase()
    .replace(/(\p{L})stra(ss|ß)e\b/gu, '$1str')
    .split(/[\s,-]+/)
    .filter(Boolean);
export const sameStreet = (text) =>
  wordsOf(text)
    .map((word) => SHORT[word] || word)
    .join(' ');

/** Every way to write a word: "ave" is ave, avenue and av. */
const spellings = (word) => {
  const short = SHORT[word] || word;
  return [word, short, ...Object.keys(SHORT).filter((long) => SHORT[long] === short)];
};
/** Can this street, with its town, be what a person is typing? The last word may be unfinished, and words may be left out: "148th n" becomes "148th Ave NE". */
export function becomes(typed, full) {
  const want = wordsOf(typed),
    words = wordsOf(full);
  let at = 0;
  return want.every((word, i) => {
    const starts = (other) => i === want.length - 1 && spellings(other).some((form) => form.startsWith(word)),
      hit = words.findIndex((other, k) => k >= at && (sameStreet(other) === sameStreet(word) || starts(other)));
    // at the front only a direction may be left out: "Main" is not "Old Main St"
    if (hit < 0 || (!i && !words.slice(0, hit).every((other) => DIRECTION.test(sameStreet(other))))) return false;
    at = hit + 1;
    return true;
  });
}

/** A point of `around`, back on the globe. */
const onGlobe = ({ latitude, longitude }, [x, y]) => {
  const [wx, wy] = toWorld(latitude, longitude),
    k = 2 * 20037508.342789244 * Math.cos((latitude * Math.PI) / 180);
  return toLatLon(wx + x / k, wy - y / k);
};

/**
 * The addresses near a spot that a half-typed one can become, the closest first. `street` is all that was typed after the number.
 * Everything comes from the tiles of the map, so the typed words stay on the device.
 */
export async function nearby(source, { latitude, longitude, number, street, reach = 2000, limit = 6 }) {
  const { address = [] } = await around(source, latitude, longitude, reach, { addresses: ['address'] }),
    same = String(number).toLowerCase(),
    found = new Map();
  for (const f of address) {
    const a = String(f.props.number).trim().toLowerCase() === same && read(f);
    if (!a) continue;
    // from the largest to the smallest: a state, then a town
    const levels = [prop(f, 'address_levels') || []].flat().map((level) => level?.value),
      area = [f.props.postal_city || levels.at(-1), levels.length > 1 && levels[0]].filter(Boolean);
    if (!becomes(street, [a.street, ...area, f.props.postcode].filter(Boolean).join(' '))) continue;
    // the flats of one house share its number
    const key = `${sameStreet(a.street)}|${sameStreet(area.join(' '))}`,
      far = Math.hypot(...a.at);
    if (!(found.get(key)?.far <= far)) found.set(key, { a, far, area: area.map((part) => (part.length > 3 ? readable(part) : part)).join(', ') });
  }
  return [...found.values()]
    .sort((p, q) => p.far - q.far)
    .slice(0, limit)
    .map(({ a, area }) => {
      const [lat, lon] = onGlobe({ latitude, longitude }, a.at);
      return { name: written(a), area, latitude: lat, longitude: lon };
    });
}

/** Where is this house number, on this street, near this spot? It reads the open address list of the map. */
export async function locate(source, { latitude, longitude, number, street }) {
  const want = sameStreet(street),
    same = String(number).toLowerCase();
  for (const reach of [500, 1600]) {
    const { address = [] } = await around(source, latitude, longitude, reach, { addresses: ['address'] }),
      hits = address
        .map(read)
        .filter((a) => a && a.number.toLowerCase() === same && sameStreet(a.street) === want)
        .sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at));
    if (hits.length) {
      const [a] = hits,
        [lat, lon] = onGlobe({ latitude, longitude }, a.at);
      return { name: written(a), latitude: lat, longitude: lon };
    }
  }
  return null;
}
