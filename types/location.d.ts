export type LocationPermission = "granted" | "denied" | "prompt" | "unsupported" | "unknown";

export interface LocationFix {
  latitude: number;
  longitude: number;
  /** Accuracy radius in meters. `null` for a fallback position. */
  accuracy: number | null;
  timestamp: number;
  /** Present and `true` only when this is the app-supplied fallback, not a device reading. */
  fallback?: true;
  /** The failure code that caused the fallback. */
  reason?: LocationErrorCode;
  /** The fallback's label, when one was supplied. */
  label?: string;
}

/** 1 = denied, 2 = unavailable, 3 = timeout (browser codes), or a Nearby3D string code. */
export type LocationErrorCode = 1 | 2 | 3 | "insecure" | "unsupported" | "hidden" | "invalid-position" | "low-accuracy" | "blocked" | "unavailable";

export interface LocationState {
  status: "requesting" | "located" | "following" | "waiting" | "stopped" | "paused" | "error" | "fallback";
  mode: "idle" | "once" | "watch";
  message: string;
}

export interface LocationTrackerOptions {
  onLocation?(position: LocationFix): void;
  onState?(state: LocationState): void;
  onError?(error: { code: LocationErrorCode; message: string }): void;
  /** Called with the current permission state and on each change. Never prompts. */
  onPermissionChange?(state: "granted" | "denied" | "prompt"): void;
  /** Opt-in default position delivered (marked `fallback: true`) when location fails. */
  fallback?: { latitude: number; longitude: number; label?: string } | null;
  /** Default `true`. Set `false` for faster, coarser (Wi-Fi/cell) readings. */
  enableHighAccuracy?: boolean;
  /** Meters of movement required between watch updates. Default 20. */
  minDistance?: number;
  /** Milliseconds required between watch updates. Default 15000. */
  minInterval?: number;
  /** Browser timeout per reading in milliseconds. Default 15000. */
  timeout?: number;
  /** Maximum age of a cached reading in milliseconds. Default 10000. */
  maximumAge?: number;
  /** Ignore readings less accurate than this many meters. Default Infinity. */
  maxAccuracy?: number;
}

export interface LocationTracker {
  /** Request one reading. Returns whether the request could start. */
  locate(): boolean;
  /** Follow foreground updates. Returns whether the request could start. */
  start(): boolean;
  stop(): void;
  permission(): Promise<LocationPermission>;
  readonly mode: "idle" | "once" | "watch";
  dispose(): void;
}

export function createLocationTracker(options?: LocationTrackerOptions, environment?: object): LocationTracker;
export function getLocationPermission(environment?: object): Promise<LocationPermission>;
export function isLocationSupported(environment?: object): boolean;
