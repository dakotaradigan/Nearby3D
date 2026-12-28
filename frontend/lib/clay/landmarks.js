// Famous places that a person can pick without a search: stars on the map, and the first suggestions while they type. Nothing goes to a server.
// Each position lies on the thing itself, so the finder gives it first. Every landmark made by hand (see maker/sights.js) is in this list.
const LIST = `Golden Gate Bridge|San Francisco|37.81976,-122.47856
San Francisco–Oakland Bay Bridge|San Francisco|37.7983,-122.3778|bay bridge
Bixby Creek Bridge|Big Sur, California|36.3714,-121.9017|bixby bridge
Hollywood Sign|Los Angeles|34.13406,-118.32159
High Roller|Las Vegas|36.11757,-115.16819|ferris wheel
Space Needle|Seattle|47.6205,-122.3493
Seattle Great Wheel|Seattle|47.60612,-122.34253|great wheel,ferris wheel
Aurora Bridge|Seattle|47.6466,-122.3473|george washington memorial bridge
Fremont Bridge|Seattle|47.6475,-122.3497
Evergreen Point Floating Bridge|Seattle|47.6405,-122.259|520 bridge,sr 520,floating bridge
Lacey V. Murrow Memorial Bridge|Seattle|47.5895,-122.27|i-90 bridge,i90,floating bridge
Tacoma Narrows Bridge|Tacoma, Washington|47.269,-122.5517
Deception Pass Bridge|Whidbey Island, Washington|48.4061,-122.645
St. Johns Bridge|Portland, Oregon|45.585,-122.7647|saint johns bridge
Lions Gate Bridge|Vancouver|49.3153,-123.1384
Mount Rushmore|South Dakota|43.8791,-103.4591
Gateway Arch|St. Louis|38.62468,-90.18479|st louis arch,saint louis arch
Mackinac Bridge|Michigan|45.8174,-84.7278
New River Gorge Bridge|West Virginia|38.0691,-81.0828
Washington Monument|Washington, D.C.|38.88948,-77.03524
Sunshine Skyway Bridge|Tampa Bay, Florida|27.6203,-82.6556
Statue of Liberty|New York|40.68925,-74.0445|liberty island
Brooklyn Bridge|New York|40.7061,-73.9969
Manhattan Bridge|New York|40.7075,-73.9908
George Washington Bridge|New York|40.8517,-73.9527
Verrazzano-Narrows Bridge|New York|40.6066,-74.0447
Leonard P. Zakim Bunker Hill Memorial Bridge|Boston|42.3687,-71.0633|zakim bridge
Christ the Redeemer|Rio de Janeiro|-22.9519,-43.2105|cristo redentor,corcovado
Tower Bridge|London|51.5055,-0.0754
London Eye|London|51.50332,-0.11955|millennium wheel,ferris wheel
Stonehenge|England|51.17888,-1.82622
Clifton Suspension Bridge|Bristol|51.4549,-2.6279
Forth Bridge|Scotland|56.0004,-3.3886
Glenfinnan Viaduct|Scotland|56.876,-5.4317|harry potter bridge
Eiffel Tower|Paris|48.8584,2.2945|tour eiffel
Pont Neuf|Paris|48.857,2.3413
Millau Viaduct|France|44.0775,3.0228|viaduc de millau
Pont du Gard|France|43.9475,4.5353
Hohenzollern Bridge|Cologne|50.9414,6.9657|hohenzollernbrucke
Øresund Bridge|Copenhagen and Malmö|55.5757,12.823|oresund bridge
Charles Bridge|Prague|50.0865,14.4114|karluv most
Széchenyi Chain Bridge|Budapest|47.499,19.0437|lanchid
Rialto Bridge|Venice|45.438,12.3359|ponte di rialto
Ponte Vecchio|Florence|43.768,11.2531
Colosseum|Rome|41.8902,12.4922|colosseo
Stari Most|Mostar|43.3373,17.815|mostar bridge,old bridge
Hagia Sophia|Istanbul|41.0086,28.9802|ayasofya
Bosphorus Bridge|Istanbul|41.0455,29.0343
Great Pyramid of Giza|Egypt|29.9792,31.1342|pyramid of khufu,cheops
Great Sphinx of Giza|Egypt|29.97526,31.13758
Taj Mahal|Agra|27.1751,78.0421
Singapore Flyer|Singapore|1.28929,103.86314|ferris wheel
Lupu Bridge|Shanghai|31.1912,121.4764
Akashi Kaikyo Bridge|Kobe|34.6166,135.0216|akashi bridge
Sydney Harbour Bridge|Sydney|-33.8523,151.2108|harbor bridge
Sydney Opera House|Sydney|-33.8568,151.2153`;

const plain = (text) =>
  String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Famous landmarks that the maker does well, bridges and statues too: { name, kind, area, latitude, longitude }. */
export const LANDMARKS = LIST.split('\n').map((line) => {
  const [name, area, at] = line.split('|'),
    [latitude, longitude] = at.split(',').map(Number);
  return { name, kind: 'landmark', area, latitude, longitude };
});
const KEYS = LIST.split('\n').map((line) => {
  const [name, , , other = ''] = line.split('|');
  return [name, ...other.split(',')].map(plain).filter(Boolean);
});

/**
 * Which of these buildings (from `findBuildings`, at the position of a landmark) is the landmark: a bridge or a statue, or else the building at that very point.
 * Undefined if the map shows none of them. The house next to it is never the landmark.
 */
export const landmarkIn = (buildings) => buildings.find((b) => b.sight) || buildings.find((b) => b.distance < 5);

/** Famous landmarks with a name that starts with `text`, or that has a word that does. It sends nothing to a server. */
export function findLandmarks(text, { limit = 3 } = {}) {
  const typed = plain(text).replace(/^the /, '');
  if (typed.length < 3) return [];
  const rank = (keys) => (keys.some((k) => k.startsWith(typed)) ? 2 : keys.some((k) => ` ${k}`.includes(` ${typed}`)) ? 1 : 0);
  return LANDMARKS.map((place, i) => [place, rank(KEYS[i])])
    .filter(([, r]) => r)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([place]) => ({ ...place }));
}
