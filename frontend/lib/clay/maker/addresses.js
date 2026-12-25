// House numbers: which address belongs to which building, and where a typed address is.
import { homeOf } from './place.js';
import { around, toLatLon, toWorld } from './tiles.js';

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
export const sameStreet = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f.]/g, '')
    .toLowerCase()
    .replace(/(\p{L})stra(ss|ß)e\b/gu, '$1str')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => SHORT[word] || word)
    .join(' ');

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
        [wx, wy] = toWorld(latitude, longitude),
        k = 2 * 20037508.342789244 * Math.cos((latitude * Math.PI) / 180),
        [lat, lon] = toLatLon(wx + a.at[0] / k, wy - a.at[1] / k);
      return { name: written(a), latitude: lat, longitude: lon };
    }
  }
  return null;
}
