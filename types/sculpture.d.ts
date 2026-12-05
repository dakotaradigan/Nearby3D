export interface PlaceInput {
  name?: string;
  kind: "building" | "park" | "water";
  /** GeoJSON Polygon in [longitude, latitude] order. Interior rings become holes. */
  geometry: { type: "Polygon"; coordinates: number[][][] };
  /** Building height in meters, when known. */
  heightM?: number;
  heightSource?: "mapped" | "estimated";
  [key: string]: unknown;
}

/** A Three.js `Group`. Typed loosely so `three` types are not required. */
export interface SculptureGroup {
  readonly isObject3D: true;
  name: string;
  traverse(callback: (node: any) => void): void;
  [key: string]: any;
}

export function createPlaceSculpture(place: PlaceInput): SculptureGroup;
export function exportSculptureGlb(object: SculptureGroup): ArrayBuffer;
