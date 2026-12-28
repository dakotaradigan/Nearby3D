/** A map credit. Show it wherever the clay place is shown or shared. */
export interface ClayCredit {
  text: string;
  url: string;
}

/** Map data for one building and its surroundings. Plain JSON, so an app can store it and mold the place again without the map. */
export interface ClayPlaceData {
  id: string;
  name?: string;
  /** Background color, as `#rrggbb`. */
  paper?: string;
  /** Color of the round base, as `#rrggbb`. */
  base?: string;
  credit?: ClayCredit[];
  [key: string]: unknown;
}

/** Corrections to what the map says about a building. Colors are `#rrggbb`. See docs/clay.md. */
export interface ClayLook {
  type?: "house" | "apartments" | "shop" | "office" | "church" | "public" | "industrial" | "other";
  floors?: number;
  wall?: { color?: string; material?: "siding" | "shingle" | "brick" | "stucco" | "stone" | "concrete" | "glass" | "metal";
    /** The lower part of the walls, when it looks different. `floors` can be a part of a floor, such as 0.4 or 1.5. */
    base?: { floors?: number; color?: string; material?: "stone" };
    [key: string]: unknown };
  trim?: string;
  roof?: { form?: "flat" | "gable" | "hip" | "pyramid" | "gambrel" | "mansard" | "shed" | "butterfly" | "dome"; color?: string; [key: string]: unknown };
  /** `garage` is the color of the garage door. `panes` gives it a row of small windows. */
  door?: { color?: string; garage?: string; panes?: boolean };
  /**
   * The openings of the front, one line per floor, the lowest first, from left to right with spaces: `w` window, `s` small window, `ww` two together,
   * `a` arched window, `W` large window, `d` door, `D` double door, `g` garage door for one car, `G` for two, `-` bare wall. "3w" is three windows.
   */
  front?: string[];
  /**
   * Parts with windows that stand out from the front. `at` goes from 0, left, to 1, right. `form: "box"` can start on a higher floor (`from`),
   * takes a `width` as a share of the front, and `windows` in the letters of `front`.
   */
  bays?: { at?: number; floors?: number; form?: "round" | "box"; from?: number; width?: number; color?: string; windows?: string; brackets?: boolean }[];
  /** A narrow strip of roof along the front, above this floor. */
  skirt?: { floor?: number; color?: string };
  /** Stone at both ends of the front. `width` is a share of half the front. */
  piers?: { color?: string; width?: number; floors?: number };
  /**
   * The signs on the building. `text` replaces the name on the big one, and `color` paints it. `logo: false` writes the names of companies in clay letters,
   * without their logos. `false` takes all signs down.
   */
  sign?: false | { text?: string; color?: string; logo?: false };
  [key: string]: unknown;
}

export interface ClayPosition {
  latitude: number;
  longitude: number;
  /** Accuracy of the position in meters. Defaults to 10. */
  accuracy?: number;
  /** Compass direction the person faces, in degrees, when known. */
  heading?: number | null;
  /** Folder with your own copy of the Overture Maps `.pmtiles` files. Defaults to Overture's newest release. */
  tiles?: string | URL;
}

export interface ClayAppearance {
  /** Words on the base. Pass "" for none. Defaults to the name on the map. The name of a shop in the building also gives that shop the large sign. */
  name?: string;
  look?: ClayLook;
  paper?: string;
  base?: string;
}

/** What to mold: a ready-made place, or the building at a position. */
export type ClaySource = ClayAppearance &
  ({ place: ClayPlaceData } | (ClayPosition & { place?: undefined; /** A building id from `findBuildings`. Defaults to the closest one. */ building?: string }));

/** A shop, or another place that people visit, inside a building. */
export interface NearbyShop {
  name: string;
  /** What it is, in a few words: "Coffee shop", "Movie theater". */
  kind: string;
  /** The key of its sign in `SIGNS`: "coffee", "movies". */
  sign: string;
}

/** For each `sign`: its color as `#rrggbb`, and the lines of its icon as an SVG path on a 24 by 24 grid. */
export const SIGNS: Readonly<Record<string, readonly [color: string, path: string]>>;
/** The version of the package, such as "0.9.3". Show it where a person can see it: then a picture of the page tells which code ran. */
export const VERSION: string;

export interface ClayPlace {
  /** The words on the base. */
  name: string;
  /** The map data the clay was made from. */
  place: ClayPlaceData;
  credit: ClayCredit[];
  /**
   * `measured` lists what a laser scan gave. It is empty for a place that has its shape from the map. `published` lists what comes from published
   * facts about a famous bridge or landmark, such as its height.
   */
  facts: { fromMap: string[]; guessed: string[]; byHand: string[]; published: string[]; measured: string[] };
  paper: string;
  base: string;
  /** The look that was molded: the map, your corrections, and guesses for the rest. */
  look: ClayLook;
  /** True when the map draws the building in detail. Its shape then comes from the map, and `look` changes only its colors. */
  mapped: boolean;
  /** What is inside the building, the best known first. Empty for the ready-made places. */
  shops: NearbyShop[];
}

/** Pixels to keep free on each side for words and buttons that lie over the view. */
export interface ClayMargin {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface ClayState {
  /**
   * With `scan`, there are three more. measuring: a laser scan is being read, and the clay waits for it. `molding` comes again when the reader
   * has ended. measured: the clay on the table has the shape that a laser measured. not-measured: it has the shape of the map.
   */
  status: "molding" | "sculpting" | "ready" | "error" | "measuring" | "measured" | "not-measured";
  /** A short sentence to show to a person. */
  message: string;
  error?: Error & { code?: ClayErrorCode };
  /** With `measuring`: how many bytes of the scan are read so far. */
  bytes?: number;
  /** With `not-measured`: why. */
  reason?: ClayScanReason;
  /** With `measured` and `not-measured`: which surveys were asked and what they said, for a bug report. */
  detail?: string;
}

/**
 * detailed: the map draws the building in three or more parts. stadium: the maker has a bowl of seats for it. tower: a laser sees only the
 * roof of a tower. For these three the map is the better source, and nothing is downloaded. saver: the browser asks pages to save data.
 * no-survey: no public survey is flown there. no-points: the surveys have too few points there. differs: the scan speaks against the map,
 * so the building is newer than the flight, or trees hide it. large: too many points for a phone. unbuilt: the maker could not build the scan.
 * slow: the scan took longer than the place waits. late: after `slow`, the scan is there and kept for the next time, and the clay on the table
 * stays as it is. store: the scan did not load. no-worker: the browser cannot start a worker on this page. blocked: the page forbids WebAssembly.
 */
export type ClayScanReason =
  | "detailed"
  | "stadium"
  | "tower"
  | "saver"
  | "no-survey"
  | "no-points"
  | "differs"
  | "large"
  | "unbuilt"
  | "slow"
  | "late"
  | "store"
  | "no-worker"
  | "blocked";

export interface ClayScanOptions {
  /** Where measured shapes are kept, so that a building is read from its laser scan only once: `get` and `set` of a `Map` work. The values are plain JSON. */
  get?(id: string): unknown;
  set?(id: string, value: unknown): unknown;
  /** How long a place waits for its scan before it takes the shape of the map, in milliseconds. 20000 when you leave it out. */
  patience?: number;
  /**
   * Your own reader in place of the public stores. For example one that asks your server, so that the stores do not learn where the people of your app are.
   * `scan` is what an earlier `current.place.scan` held. Without one, `why` is the reason.
   */
  read?(place: ClayPlaceData, options: { signal: AbortSignal; onProgress(state: { bytes: number }): void }): Promise<{ scan: unknown; why?: ClayScanReason; bytes?: number }>;
}

/**
 * position: the latitude or longitude is not valid. no-building: the map shows no building there. map: the map did not answer.
 * place: the place data has no outline. webgl: the browser did not start 3D graphics, or stopped them. blocked: the page forbids WebAssembly.
 * maker: the background worker stopped. search: the search service did not answer.
 */
export type ClayErrorCode = "position" | "no-building" | "map" | "place" | "webgl" | "blocked" | "maker" | "search";

export type ClayPlaceOptions = ClaySource & {
  /** An element, or a CSS selector for one. */
  container: HTMLElement | string;
  /** Accessible label. Defaults to one with the place's name. */
  label?: string;
  /** `false` shows the place at once, without the sculpting and the slow sway. */
  animate?: boolean;
  /** `true` lets one finger tilt and the wheel zoom. By default the page still scrolls over the clay. */
  zoom?: boolean;
  /** `false` hides the map credit. Show `current.credit` near the clay yourself. */
  credit?: boolean;
  /**
   * Experimental, and only for the USA. `true` reads the real shape of a building from a public laser survey before the place is molded,
   * so a place is molded one time. With `get` and `set`, each shape is kept, so the next visit has it at once. See docs/clay.md.
   */
  scan?: boolean | ClayScanOptions;
  margin?: ClayMargin;
  onState?(state: ClayState): void;
  /** Aborting removes the clay place. */
  signal?: AbortSignal;
};

export interface ClayView {
  readonly element: HTMLElement;
  readonly current: ClayPlace | null;
  /**
   * Swap in another place. Rejects with an `AbortError` when a newer place comes first.
   * With `place: view.current.place` and another `look` or `name`, only the building is worked again.
   */
  show(source: ClaySource & { label?: string }): Promise<ClayPlace>;
  /** Turn the model, in radians. */
  turn(yaw: number, pitch?: number): void;
  setMargin(margin: ClayMargin): void;
  toImage(options?: { width?: number; height?: number; type?: "image/png" | "image/jpeg" | "image/webp"; quality?: number }): Promise<Blob>;
  toGLB(): Promise<ArrayBuffer>;
  dispose(): void;
}

export interface NearbyBuilding {
  id: string;
  name: string | null;
  /** Meters from the position. 0 when the position is inside the outline. */
  distance: number;
  height: number | null;
  /** Ground area in square meters. */
  area: number;
  /** Polygons, then rings, then [east, north] in meters from the position. */
  outline: number[][][][];
  /**
   * What is inside, the best known first. `at` is [east, north] in meters from the position.
   * Only with `shops: true`, and a moment after the first `found` on a map. `null` when the list did not load.
   */
  shops?: (NearbyShop & { id: string; at: [number, number] })[] | null;
  /** House number and street, with `addresses: true` and on a map. `null` when the map does not know it. */
  address?: string | null;
  /** Only for a place that is not a building: "bridge", or the kind of a landmark, such as "wheel" or "arch". Its `height` is then `null`. */
  sight?: string;
}

/** Put a clay place in an element of the page. */
export function createClayPlace(options: ClayPlaceOptions): Promise<ClayView>;
/** Mold a place without showing it. Also runs in Node. */
export function moldClay(options: ClaySource & { signal?: AbortSignal }): Promise<ClayPlace & { toGLB(): Promise<ArrayBuffer> }>;
/**
 * Mold a place that a person will probably ask for next, for example while a card asks "Is it this one?". `show`, `createClayPlace` or
 * `moldClay` with the same options then has it at once. Only the last one is kept. It reads the same map data as making the place.
 */
export function prepareClay(options: ClaySource): void;
/** Get the street map ready before a person opens it, so that `createClayMap` shows streets and buildings sooner. */
export function prepareClayMap(options?: { tiles?: string | URL }): Promise<void>;
/** The buildings, bridges, and landmarks around a position, best guess first. `sure` is false when the first two are too close to call. */
export function findBuildings(options: ClayPosition & { limit?: number; /** Also list what is inside each building. */ shops?: boolean; /** Also give the house number and street of each building. */ addresses?: boolean; signal?: AbortSignal }): Promise<{ sure: boolean; buildings: NearbyBuilding[] }>;

export interface ClayMapState {
  /** looking: the map is on its way. found: `buildings` has the closest ones. empty: no building is close. error: the map did not answer. */
  status: "looking" | "found" | "empty" | "error";
  /** A short sentence to show to a person. */
  message: string;
  error?: Error;
  /** Where the person stands. Pass it to `createClayPlace` with `building: chosen.id`. */
  position: { latitude: number; longitude: number; accuracy: number } | null;
  /** Up to three, the best guess first. */
  buildings: NearbyBuilding[];
  chosen: NearbyBuilding | null;
  /** The shop that the person picked, inside `chosen`. */
  shop: (NearbyShop & { id: string }) | null;
}

export interface ClayMapMargin extends ClayMargin {
  /** Boxes that names on the map keep clear of: [left, top, right, bottom] in pixels. */
  avoid?: [number, number, number, number][];
}

export interface ClayMap {
  readonly element: HTMLElement;
  /** The middle of the map, and how many meters its shorter side shows. */
  readonly view: { latitude: number; longitude: number; across: number };
  /**
   * Put the person at a position, fly there, and find the closest buildings, bridges, and landmarks. With `name`, the one that has this name comes first.
   * An entry of `LANDMARKS` can go in as it is.
   */
  stand(position: { latitude: number; longitude: number; accuracy?: number | null; heading?: number | null; name?: string; kind?: string }): Promise<{ sure: boolean; buildings: NearbyBuilding[] } | null>;
  /** Pick one of the buildings that were found, and with `shopId` also a shop inside it. */
  choose(id: string, shopId?: string): void;
  /** Take the person and the buildings off the map. */
  clear(): void;
  /** Fly to a position. `across` is how many meters the shorter side of the map shows. */
  go(view: { latitude: number; longitude: number; across?: number }): Promise<void>;
  /** Fly out to the whole world. */
  goHome(): Promise<void>;
  /** Zoom by a factor: 2 comes closer, 0.5 goes away. */
  zoom(by: number): void;
  setMargin(margin: ClayMapMargin): void;
  dispose(): void;
}

/** A world map in clay colors. People tap where they are, and pick their building. */
export function createClayMap(options: {
  /** An element, or a CSS selector for one. */
  container: HTMLElement | string;
  /** Where to open. Without a position, the map opens on the whole world. */
  latitude?: number;
  longitude?: number;
  /** How many meters the shorter side of the first view shows. Defaults to 700. */
  across?: number;
  margin?: ClayMapMargin;
  label?: string;
  /** `false` hides the map credit. Show it near the map yourself. */
  credit?: boolean;
  /** Folder with your own copy of the Overture Maps `.pmtiles` files. */
  tiles?: string | URL;
  onState?(state: ClayMapState): void;
  /** Aborting removes the map. */
  signal?: AbortSignal;
}): Promise<ClayMap>;

export interface ClayTown {
  name: string;
  /** Two-letter code of the state, in the United States only. */
  state: string | null;
  country: string;
  latitude: number;
  longitude: number;
}

/** Towns with 5,000 people or more whose name starts with the text, the largest first. It sends nothing to a server. */
export function findTowns(text: string, options?: { limit?: number }): Promise<ClayTown[]>;

export interface ClayLandmark {
  name: string;
  kind: "landmark";
  /** Town and state or country. */
  area: string;
  latitude: number;
  longitude: number;
}

/** Famous landmarks. The map shows them as stars. */
export const LANDMARKS: readonly ClayLandmark[];
/** The landmarks whose name has a word that starts with the text, from three letters. It sends nothing to a server. */
export function findLandmarks(text: string, options?: { limit?: number }): ClayLandmark[];

export interface FoundPlace {
  name: string;
  kind: "place" | "address" | "street" | "town";
  /** Street, town, state, and country, to tell places with the same name apart. */
  area: string;
  latitude: number;
  longitude: number;
}

/**
 * Schools, shops, addresses, streets, and towns by name, the best match first. This sends the text to a search service:
 * [Photon](https://photon.komoot.io), unless you pass your own `url`. Call it when a person submits a search, or with `typing` on each key.
 */
export function findPlaces(text: string, options?: {
  /** Puts places near this position first. It is rounded to about 1 km. */
  latitude?: number;
  longitude?: number;
  limit?: number;
  /** The `/api/` address of your own Photon server. */
  url?: string | URL;
  tiles?: string | URL;
  /**
   * The text may be unfinished: "400 Broad" finds 400 Broad Street. An address close to `latitude` and `longitude` comes from
   * the open address list of the map, and its text goes to no search service. Text that says too little finds nothing.
   * The call waits for a short pause before it asks a search service. Stop the call before it with `signal`.
   */
  typing?: boolean;
  /** A public Mapbox token, tied to your site. Text that starts with a number then goes to Mapbox first. */
  mapbox?: string;
  signal?: AbortSignal;
}): Promise<FoundPlace[]>;
