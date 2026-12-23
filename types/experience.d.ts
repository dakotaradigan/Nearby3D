import type { ModelSource } from "./index.js";

export interface Place {
  id: string;
  name: string;
  kind: "building" | "park" | "water";
  latitude?: number;
  longitude?: number;
  geometry: { type: "Polygon"; coordinates: number[][][] };
  [key: string]: unknown;
}

export interface Attribution { text: string; url: string; license: string }
export interface PlaceResults { places: Place[]; center: { latitude: number; longitude: number } | null; attribution: Attribution | null; [key: string]: unknown }
export interface BuiltPlace { place: Place; bytes: ArrayBuffer; attribution: Attribution | null }

export interface ExperienceState {
  status: "loading" | "idle" | "searching" | "building" | "ready" | "error";
  message: string;
  place?: Place;
}

export interface NearbyExperienceOptions {
  container: HTMLElement;
  /** Same-origin place endpoint. Default "/api/places". */
  endpoint?: string;
  fetch?: typeof fetch;
  onState?(state: ExperienceState): void;
  onResults?(results: PlaceResults): void;
  onPlace?(place: BuiltPlace | null): void;
  signal?: AbortSignal;
  /** Model shown first and after reset(). Without one, the container stays empty until the first place. */
  initialModel?: ModelSource;
  initialPoster?: string;
  /** Name used in status messages for the initial model. */
  initialLabel?: string;
}

export interface NearbyExperience {
  search(input: string | { latitude: number; longitude: number }): Promise<BuiltPlace | null>;
  select(id: string): Promise<BuiltPlace | null>;
  reset(): Promise<true | null>;
  dispose(): void;
  readonly current: BuiltPlace | null;
  readonly results: PlaceResults;
}

export function createNearbyExperience(options: NearbyExperienceOptions): Promise<NearbyExperience>;
