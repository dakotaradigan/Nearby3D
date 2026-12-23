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
  wall?: { color?: string; material?: "siding" | "shingle" | "brick" | "stucco" | "stone" | "concrete" | "glass" | "metal"; [key: string]: unknown };
  trim?: string;
  roof?: { form?: "flat" | "gable" | "hip" | "pyramid" | "gambrel" | "mansard" | "shed" | "butterfly" | "dome"; color?: string; [key: string]: unknown };
  door?: { color?: string };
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
  /** Words on the base. Pass "" for none. Defaults to the name on the map. */
  name?: string;
  look?: ClayLook;
  paper?: string;
  base?: string;
}

/** What to mold: a ready-made place, or the building at a position. */
export type ClaySource = ClayAppearance &
  ({ place: ClayPlaceData } | (ClayPosition & { place?: undefined; /** A building id from `findBuildings`. Defaults to the closest one. */ building?: string }));

export interface ClayPlace {
  /** The words on the base. */
  name: string;
  /** The map data the clay was made from. */
  place: ClayPlaceData;
  credit: ClayCredit[];
  facts: { fromMap: string[]; guessed: string[]; byHand: string[] };
  paper: string;
  base: string;
}

export interface ClayState {
  status: "molding" | "sculpting" | "ready" | "error";
  /** A short sentence to show to a person. */
  message: string;
  error?: Error & { code?: ClayErrorCode };
}

/**
 * position: the latitude or longitude is not valid. no-building: the map shows no building there. map: the map did not answer.
 * place: the place data has no outline. webgl: the browser did not start 3D graphics. blocked: the page forbids WebAssembly.
 * maker: the background worker stopped.
 */
export type ClayErrorCode = "position" | "no-building" | "map" | "place" | "webgl" | "blocked" | "maker";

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
  onState?(state: ClayState): void;
  /** Aborting removes the clay place. */
  signal?: AbortSignal;
};

export interface ClayView {
  readonly element: HTMLElement;
  readonly current: ClayPlace | null;
  /** Swap in another place. Rejects with an `AbortError` when a newer place comes first. */
  show(source: ClaySource & { label?: string }): Promise<ClayPlace>;
  /** Turn the model, in radians. */
  turn(yaw: number, pitch?: number): void;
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
}

/** Put a clay place in an element of the page. */
export function createClayPlace(options: ClayPlaceOptions): Promise<ClayView>;
/** Mold a place without showing it. Also runs in Node. */
export function moldClay(options: ClaySource & { signal?: AbortSignal }): Promise<ClayPlace & { toGLB(): Promise<ArrayBuffer> }>;
/** The buildings around a position, best guess first. `sure` is false when the first two are too close to call. */
export function findBuildings(options: ClayPosition & { limit?: number; signal?: AbortSignal }): Promise<{ sure: boolean; buildings: NearbyBuilding[] }>;
