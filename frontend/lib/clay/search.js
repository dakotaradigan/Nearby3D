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
/** "12 5th ave ne, Seattle" -> { number: "12", street: "5th avenue northeast", rest: "Seattle" }. Null when it is no address that starts with a number. */
export function readAddress(text) {
  const [, number, street, rest] = text.trim().match(/^(\d+[a-z]?)\s+([^,]*\p{L}[^,]*),?\s*(.*)$/iu) || [];
  if (!number) return null;
  const words = street.trim().split(/\s+/);
  const full = words.map((word, i) => {
    const key = word.toLowerCase().replace(/\.$/, '');
    if (WAY[key] && words.length > 1) return WAY[key];
    // "St" at the start is a saint
    return i && LONG[key] ? LONG[key] : word;
  });
  return { number, street: full.join(' '), rest };
}

const kindOf = ({ osm_key: key, type, housenumber, name }) =>
  key === 'highway' || type === 'street' ? 'street' : key === 'place' || /^(city|district|locality|county|state|country)$/.test(type) ? 'town' : housenumber && !name ? 'address' : 'place';
/** One answer of the service, in the words that a person needs to tell it from the others. */
function read({ properties: p = {}, geometry }) {
  const [longitude, latitude] = geometry?.coordinates || [];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90) return null;
  const line = p.housenumber && p.street ? (FIRST.test(p.countrycode) ? `${p.housenumber} ${p.street}` : `${p.street} ${p.housenumber}`) : p.street,
    name = p.name || line,
    area = [p.name && line, p.city || p.district || p.county, p.state, p.country].filter((part, i, all) => part && part !== name && all.indexOf(part) === i);
  return name ? { name, kind: kindOf(p), area: area.join(', '), latitude, longitude, number: p.housenumber } : null;
}

/**
 * Schools, shops, addresses, streets and towns by name, the best match first. This sends `text` to a search service:
 * Photon by Komoot, unless `url` names your own. `latitude` and `longitude` put places close by first.
 */
export async function findPlaces(text, { latitude, longitude, limit = 6, url = PHOTON, tiles, signal } = {}) {
  const typed = String(text).trim().slice(0, 160);
  if (typed.length < 2) return [];
  const late = AbortSignal.timeout(9000),
    stop = signal ? (AbortSignal.any?.([signal, late]) ?? signal) : late;
  const search = async (words) => {
    const query = new URL(url);
    query.searchParams.set('q', words);
    query.searchParams.set('limit', String(limit * 2)); // one street often comes in pieces
    query.searchParams.set('lang', 'en');
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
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
    const seen = new Set();
    return (Array.isArray(list) ? list : [])
      .map(read)
      .filter((place) => place && !seen.has(`${place.name}|${place.area}`) && seen.add(`${place.name}|${place.area}`));
  };

  const home = readAddress(typed);
  if (!home) return tidy(await search(typed), limit);
  // the service often knows the street and not the house. The open address list on the map knows the house
  const { number, street, rest } = home,
    same = (place) => place.number?.toLowerCase() === number.toLowerCase();
  let found = await search([number, street, rest].filter(Boolean).join(' '));
  if (!found.length) found = await search([street, rest].filter(Boolean).join(' '));
  if (!found.some(same)) {
    const streets = found.filter((place) => place.kind === 'street').slice(0, 3),
      houses = await Promise.all(
        streets.map((at) =>
          ask({ locate: { latitude: at.latitude, longitude: at.longitude, number, street: at.name, tiles: address(tiles) } }, stop).then(
            (house) => house && { ...house, kind: 'address', area: at.area },
            () => null,
          ),
        ),
      );
    signal?.throwIfAborted();
    found.unshift(...houses.filter(Boolean));
  }
  return tidy(found, limit);
}
const tidy = (list, limit) => list.slice(0, limit).map(({ name, kind, area, latitude, longitude }) => ({ name, kind, area, latitude, longitude }));
