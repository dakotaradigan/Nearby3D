export const MAP_ATTRIBUTION: { readonly text: string; readonly url: string; readonly license: string };

export class PlaceError extends Error {
  constructor(message: string, status?: number, code?: string);
  status: number;
  code: string;
}

export interface PlaceServiceOptions {
  fetch?: typeof fetch;
  /** Photon-compatible geocoder. Default: public Photon. */
  geocoderUrl?: string;
  /** Overpass endpoint. Default: Dresel regional servers. */
  overpassUrl?: string;
  userAgent?: string;
  timeoutMs?: number;
  minIntervalMs?: number;
  now?: () => number;
}

export interface PlaceService {
  search(input: ({ query: string } | { latitude: number; longitude: number }) & { signal?: AbortSignal }): Promise<unknown>;
  [key: string]: unknown;
}

export function createPlaceService(options?: PlaceServiceOptions): PlaceService;
export function validateSearch(input: unknown): { query: string } | { latitude: number; longitude: number };
