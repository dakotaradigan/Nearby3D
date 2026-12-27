// Finds a school, a shop, an address or a street by its name. See docs/clay.md.
import { address, ask } from './client.js';

const PHOTON = 'https://photon.komoot.io/api/';
/** In these countries the number comes first: "12 Main St". Elsewhere it follows: "Rungestraße 12". */
const FIRST = /^(US|CA|AU|NZ|FR|LU|GB|IE)$/;

// the search service knows streets by their full names
const LONG = Object.fromEntries(
  'ave avenue,av avenue,rd road,ln lane,dr drive,blvd boulevard,ct court,pl place,ter terrace,cir circle,hwy highway,pkwy parkway,sq square,trl trail,st street'
    .split(',')
    .map((pair) => pair.split(' ')),
);
const WAY = { n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest' };
/**
 * "12 5th ave ne, Seattle" -> { number: "12", street: "5th avenue northeast", rest: "Seattle" }. Null when it is no address that starts with a number.
 * In a text that a person is still `typing`, the last word stays when it can become the full one: the "s" of "12 Broad s" is no south yet.
 */
export function readAddress(text, typing = false) {
  const [, number, street, rest] = text.trim().match(/^(\d+[a-z]?)\s+([^,]*\p{L}[^,]*),?\s*(.*)$/iu) || [];
  if (!number) return null;
  const words = street.trim().split(/\s+/);
  const full = words.map((word, i) => {
    const key = word.toLowerCase().replace(/\.$/, '');
    if (typing && !rest && i === words.length - 1 && (LONG[key] || WAY[key])?.startsWith(key)) return word;
    if (WAY[key] && words.length > 1) return WAY[key];
    // "St" at the start is a saint
    return i && LONG[key] ? LONG[key] : word;
  });
  return { number, street: full.join(' '), rest };
}

// the service knows most bridges as a piece of street. A person who types the name of a bridge wants the bridge
const BRIDGE = /(\bbridge|\bviaduct|\bcrossing|brücke|\bbrug|\bviadukt)$|^(pont|ponte|puente|viaduc|viaducto) (d'|d’|del?|della|di|du|des|neuf|vecchio)/i;
const kindOf = ({ osm_key: key, type, housenumber, name }) =>
  key === 'highway' || type === 'street' ? (BRIDGE.test(name) ? 'place' : 'street') : key === 'place' || /^(city|district|locality|county|state|country)$/.test(type) ? 'town' : housenumber && !name ? 'address' : 'place';
/** One answer of the service, in the words that a person needs to tell it from the others. */
function read({ properties: p = {}, geometry }) {
  const [longitude, latitude] = geometry?.coordinates || [];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90) return null;
  const line = p.housenumber && p.street ? (FIRST.test(p.countrycode) ? `${p.housenumber} ${p.street}` : `${p.street} ${p.housenumber}`) : p.street,
    name = p.name || line,
    area = [p.name && line, p.city || p.district || p.county, p.state, p.country].filter((part, i, all) => part && part !== name && all.indexOf(part) === i);
  return name ? { name, kind: kindOf(p), area: area.join(', '), latitude, longitude, number: p.housenumber } : null;
}

/** An address with a letter or two of a street, or a name of three letters. A number alone can be anything. */
const enough = (typed, home) =>
  home
    ? home.street.split(' ').some((word) => word.length > 1 && !Object.entries(WAY).flat().includes(word.toLowerCase()))
    : typed.length > 2 && /\p{L}/u.test(typed);

/**
 * Schools, shops, addresses, streets and towns by name, the best match first. This sends `text` to a search service:
 * Photon by Komoot, unless `url` names your own. `latitude` and `longitude` put places close by first.
 *
 * With `typing`, the text may be unfinished. An address close to `latitude` and `longitude` then comes from the open address
 * list of the map, and the text goes to the search service only when there is none. Call it when a person pauses, not on each key.
 */
export async function findPlaces(text, { latitude, longitude, limit = 6, url = PHOTON, tiles, typing = false, signal } = {}) {
  const typed = String(text).trim().slice(0, 160),
    home = readAddress(typed, typing);
  if (typed.length < 2 || (typing && !enough(typed, home))) return [];
  const late = AbortSignal.timeout(9000),
    stop = signal ? (AbortSignal.any?.([signal, late]) ?? signal) : late,
    here = Number.isFinite(latitude) && Number.isFinite(longitude);
  const search = async (words) => {
    const query = new URL(url);
    query.searchParams.set('q', words);
    query.searchParams.set('limit', String(limit * 2)); // one street often comes in pieces
    query.searchParams.set('lang', 'en');
    if (here) {
      // about 1 km: enough to know the town, and not where a person stands
      query.searchParams.set('lat', latitude.toFixed(2));
      query.searchParams.set('lon', longitude.toFixed(2));
    }
    let list;
    try {
      const answer = await fetch(query, { signal: stop, referrerPolicy: 'no-referrer', credentials: 'omit' });
      if (!answer.ok) throw new Error(`status ${answer.status}`);
      list = (await answer.json()).features;
    } catch (cause) {
      if (signal?.aborted) throw signal.reason;
      throw Object.assign(new Error('The search service did not answer. Type a town, then find the building on the map.', { cause }), { code: 'search' });
    }
    return once((Array.isArray(list) ? list : []).map(read).filter(Boolean));
  };

  if (!home) return tidy(await search(typed), limit);
  const { number, street, rest } = home,
    same = (place) => place.number?.toLowerCase() === number.toLowerCase();
  if (typing && here) {
    const close = await ask({ nearby: { latitude, longitude, number, street: `${street} ${rest}`, limit, tiles: address(tiles) } }, stop).catch(() => []);
    signal?.throwIfAborted();
    if (close.length) return close.map((place) => ({ ...place, kind: 'address' }));
  }
  let found = await search([number, street, rest].filter(Boolean).join(' '));
  if (!found.length) found = await search([street, rest].filter(Boolean).join(' '));
  // the service often knows the street and not the house. The open address list on the map knows the house
  const known = new Set(found.filter(same).map((place) => place.area)),
    streets = found.filter((place) => place.kind === 'street' && !known.has(place.area)).slice(0, typing ? 3 : 5),
    houses = await Promise.all(
      streets.map((at) =>
        ask({ locate: { latitude: at.latitude, longitude: at.longitude, number, street: at.name, tiles: address(tiles) } }, stop).then(
          (house) => house && { ...house, kind: 'address', area: at.area, number },
          () => null,
        ),
      ),
    );
  signal?.throwIfAborted();
  // a house takes the place of its street, because the service puts what is close first
  const all = once(found.map((place) => houses[streets.indexOf(place)] || place));
  return tidy([...all.filter(same), ...all.filter((place) => !same(place))], limit);
}
const once = (list) => [...new Map(list.map((place) => [`${place.name}|${place.area}`, place])).values()];
const tidy = (list, limit) => list.slice(0, limit).map(({ name, kind, area, latitude, longitude }) => ({ name, kind, area, latitude, longitude }));
