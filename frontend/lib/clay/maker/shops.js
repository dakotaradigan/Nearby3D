// The shops and places inside a building: a coffee shop, a cinema, a book store. Only places that a person can walk into:
// the map also lists lawyers, therapists and people who work from home, and those are nobody's business here.
import { logoOf } from './logos.js';
import { around } from './tiles.js';
import { homeOf } from './place.js';

// Overture's basic categories -> the sign that stands for them (see ../signs.js)
const SIGN = Object.fromEntries(
  Object.entries({
    coffee: 'coffee_shop cafe non_alcoholic_beverage_venue',
    food: 'restaurant casual_eatery fast_food_restaurant food_court food_truck_stand food_and_drink smoothie_juice_bar',
    drinks: 'bar lounge brewery winery distillery alcoholic_beverage_venue',
    movies: 'movie_theater',
    books: 'library books_music_and_video_store',
    stage: 'theatre_venue music_venue performing_arts_venue comedy_club dance_club event_venue musical_instrument_and_pro_audio_store',
    art: 'museum art_gallery cultural_center planetarium',
    play: 'arcade gaming_venue casino amusement_park amusement_attraction aquarium zoo stadium_arena toys_and_games_store',
    shop: `shopping_mall department_store fashion_and_apparel_store second_hand_store electronics_store personal_care_and_beauty_store
      hardware_home_and_garden_store specialty_store sporting_goods_store arts_crafts_and_hobby_store flowers_and_gifts_store animal_and_pet_store
      discount_store office_supply_store auto_dealer vehicle_dealer vehicle_parts_store kiosk`,
    groceries: 'food_and_beverage_store convenience_store superstore warehouse_club_store farmers_market market',
    hotel: 'hotel lodging resort inn bed_and_breakfast',
    sport: 'gym fitness_studio sports_complex swimming_pool skating_rink',
    care: 'personal_or_beauty_service wellness_service laundry_service',
    health: 'hospital pharmacy_and_drug_store emergency_department urgent_care_clinic',
    bank: 'bank_or_credit_union',
    church: 'christian_place_of_worship',
    mosque: 'muslim_place_of_worship',
    temple: 'place_of_worship jewish_place_of_worship hindu_place_of_worship buddhist_place_of_worship',
    school: 'college_university elementary_school middle_school high_school preschool place_of_learning',
    train: 'train_station',
    plane: 'airport',
    fuel: 'gas_station fueling_station',
    civic: 'courthouse government_office police_station fire_station community_center civic_center embassy',
  }).flatMap(([sign, list]) => list.split(/\s+/).map((category) => [category, sign])),
);
// these categories also hold people and services without a shop
const ONLY = { personal_or_beauty_service: /^(hair_salon|beauty_salon|nail_salon|barber|tattoo_and_piercing|shoe_repair)$/, wellness_service: /spa$|sauna|bath/ };
const NEVER = /adult|escort|strip_club/;
const WORDS = {
  christian_place_of_worship: 'Church',
  muslim_place_of_worship: 'Mosque',
  jewish_place_of_worship: 'Synagogue',
  hindu_place_of_worship: 'Temple',
  buddhist_place_of_worship: 'Temple',
  theatre_venue: 'Theater',
  bank_or_credit_union: 'Bank',
  college_university: 'University',
  food_and_drink: 'Food and drink',
  non_alcoholic_beverage_venue: 'Drinks',
  casual_eatery: 'Casual food',
};
// people know a building by these, more than by a hair salon
const KNOWN = { movies: 0.15, hotel: 0.1, stage: 0.08, art: 0.08, books: 0.08, coffee: 0.05, groceries: 0.05, care: -0.2, bank: -0.05 };

const words = (category, exact) => {
  const text = WORDS[category] || (/_place_of_worship$|^gay_/.test(exact) ? category : exact || category).replaceAll('_', ' ');
  return text[0].toUpperCase() + text.slice(1);
};
const plain = (name) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** A place on the map -> { id, name, sign, kind, brand, logo, score }, or null when it is closed, doubtful, or no place to walk into. */
export function shop({ props }) {
  const name = props['@name']?.trim(),
    category = props.basic_category,
    exact = props.taxonomy?.match(/"primary": ?"(\w+)"/)?.[1] || category,
    sign = SIGN[category];
  if (!name || !sign || !(props.confidence >= 0.6) || /closed/.test(props.operating_status) || NEVER.test(exact)) return null;
  if (ONLY[category] && !ONLY[category].test(exact)) return null;
  const brand = props.brand?.match(/"primary": ?"([^"\\]+)"/)?.[1];
  return {
    id: props.id,
    name,
    sign: /music|record|video/.test(exact) && sign === 'books' ? 'shop' : sign,
    kind: words(category, exact),
    brand,
    logo: logoOf({ name, brand, wikidata: props.brand?.match(/"wikidata": ?"(Q\d+)"/)?.[1], sign }),
    sure: props.confidence,
    score: props.confidence + (KNOWN[sign] || 0) + (/"primary"/.test(props.brand) ? 0.1 : 0),
  };
}

/** The best known first. The map often has the same shop twice, under almost the same name. */
export function best(list) {
  const kept = [];
  for (const s of list.sort((a, b) => b.score - a.score)) {
    const key = plain(s.name);
    if (!kept.some((o) => o.sign === s.sign && ((s.brand && s.brand === o.brand) || key.startsWith(o.key) || o.key.startsWith(key)))) kept.push({ ...s, key });
  }
  return kept.map(({ key, score, ...s }) => s);
}

/**
 * Which places are in which building? The one around the point, or else the closest one: many points sit on the sidewalk in front of the door.
 * @returns a map from building id to its places
 */
export async function inside(source, lat, lon, reach, buildings) {
  const found = new Map(),
    { place = [] } = await around(source, lat, lon, reach, { places: ['place'] });
  for (const f of place) {
    const s = shop(f);
    if (!s) continue;
    const [x, y] = f.geom[0][0],
      id = homeOf([x, y], buildings, 12)?.building.id;
    if (id) found.set(id, [...(found.get(id) || []), { ...s, at: [+x.toFixed(1), +y.toFixed(1)] }]);
  }
  for (const [id, list] of found) found.set(id, best(list));
  return found;
}

// a building of this class takes the name of a place with one of these signs
const OWNER = [
  [/^(school|university)$/, /school/],
  [/^(church|cathedral|chapel)$/, /church|mosque|temple/],
  [/^hotel$/, /hotel/],
  [/^supermarket$/, /groceries/],
  [/^public$/, /civic|health|stage|art|movies|books|sport/],
];
/** What people call a building that has no name on the map: the school in a school building, or the best known shop if there are only a few. Never for a home. */
export function known(use, shops = []) {
  if (/house|residential|apartments|garage|shed/.test(use)) return null;
  const [, sign] = OWNER.find(([is]) => is.test(use)) || [],
    owner = sign && shops.find((s) => sign.test(s.sign));
  return called(owner) || (shops.length < 4 && called(shops[0])) || null;
}
// the station that the map calls "Panjabi Corp" is "76" to everyone who drives by
const called = (s) => (s?.logo && s.brand && !logoOf({ name: s.name, brand: s.name, sign: s.sign }) ? s.brand : s?.name);

/** The part of a name that the clay letters can write: "Joy Garden 樂園" becomes "Joy Garden". A name with no such part stays as it is. */
export const written = (t) => {
  const latin = t.replace(/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+/gu, ' ');
  if (latin === t || !/\p{L}.*\p{L}/u.test(latin)) return t;
  return latin
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)/g, ')')
    .replace(/\(\)/g, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.!?)]+$/gu, '')
    .replace(/\s+/g, ' ');
};
/** What stands on the sign: the brand if it has one, else the name without its branch or a remark. */
const says = ({ name, brand }) =>
  written(brand || name)
    .replace(/&amp;?/g, '&')
    .split(/ [-–|@•] |[(,|:]/)[0]
    .replace(/ (inc|llc|corp|ltd|limited|gmbh)\.?$/i, '')
    .replace(/(\S+) (company|co\.?|usa?|uk)$/i, (all, before) => (/^(and|&|et)$/i.test(before) ? all : before))
    .trim();
// a name from the register of companies hangs over no door
const PAPERWORK = /\b(llc|inc|corp|corporation|ltd|limited|gmbh|holdings|enterprises|investments|group|phd|md)\b/i;
const SMALL = 260; // m². Below this, a building that the map calls just a building is most often a home
const OPEN = /coffee|food|drinks|movies|books|stage|art|play|shop|groceries|hotel|sport|fuel/;
/**
 * The signs on a building: [{ text, sign, logo, main }], at most three. The main one is what people call the whole building, the others are shops that the map is sure about.
 * A supermarket with a coffee bar inside gets a big sign and a small one. A mall gets small ones, for the best known shops.
 * A home gets none, and where people live above shops, or may live, only a shop that the map is sure about gets one.
 * @param picked the name of the shop that a person came for. It gets the big sign, also when it is one of many. `at` then says where in the building it is
 */
export function boards({ use = 'yes', name, size = 1e3, height }, shops = [], picked = '') {
  if (/^(house|detached|residential|semidetached_house|terrace|garage|garages|shed|bungalow|cabin|hut)$/.test(use)) return [];
  const careful = /apartments|dormitory/.test(use) || (use === 'yes' && (size < SMALL ? !(height > 11) : size < 520 && height < 7)),
    same = (a, b) => a.startsWith(b) || b.startsWith(a),
    wanted = plain(picked) && (shops.find((s) => plain(s.name) === plain(picked)) || shops.find((s) => same(plain(s.name), plain(picked)))),
    few = shops.length < 4,
    list = shops
      .filter((s) => s === wanted || s.brand || s.logo || (!PAPERWORK.test(few && s === shops[0] ? says(s) : s.name) && (careful ? s.sure >= 0.9 && OPEN.test(s.sign) : s.sure >= 0.75)))
      .filter((s) => !/church|mosque|temple/.test(s.sign) && !/food truck|kiosk|farmers market/i.test(s.kind))
      // the map's own name for the building is the best one: not the company that owns a market, and not the pharmacy in the store
      .map((s) => ({ ...s, wanted: s === wanted, text: says(name && plain(s.name).startsWith(plain(name)) ? { name } : s) }))
      .filter((s) => s.text.length > 1),
    [, sign] = OWNER.find(([is]) => is.test(use)) || [],
    owner =
      (name && list.find((s) => same(plain(name), plain(s.text)))) ||
      (sign && list.find((s) => sign.test(s.sign))) ||
      // the grocery store in a low, wide building, with small shops at its side
      (/^(yes|retail|commercial)$/.test(use) && size > 1200 && !(height > 15) && list.find((s) => s.brand && s.sign === 'groceries')) ||
      (few && !/apartments|dormitory|office/.test(use) && list[0]),
    main = list.find((s) => s.wanted) || owner,
    out = main ? [main] : [];
  // a gas station sells one brand. A second one on the map is the owner before
  for (const s of list) if (out.length < 3 && !(s.sign === 'fuel' && out.some((o) => o.sign === 'fuel')) && (s.brand || s.logo || s.sure >= 0.9) && !out.some((o) => same(plain(o.text), plain(s.text)) || (s.logo && s.logo === o.logo))) out.push(s);
  return out.map((s) => ({ text: s.text, sign: s.sign, ...(s.logo && { logo: s.logo }), ...(s === main && { main: true }), ...(s.at && s !== owner && { at: s.at }) }));
}

/** The places of one tile for the street map, the best known first: [id, name, sign, kind, x, y] in 1/4096 of the tile's width. */
export async function signs(source, x, y) {
  const l = await source.layer('places', x, y, 'place'),
    k = 4096 / l.extent;
  return l.features
    .flatMap((f) => {
      const s = shop(f),
        [px, py] = f.geom[0][0];
      return s && px >= 0 && py >= 0 && px < l.extent && py < l.extent ? [[s, px * k, py * k]] : [];
    })
    .sort((a, b) => b[0].score - a[0].score)
    .map(([s, px, py]) => [s.id, s.name, s.sign, s.kind, px, py]);
}
