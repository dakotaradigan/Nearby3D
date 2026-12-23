export * from "./clay.js";
export * from "./location.js";

export type ModelSource = string | URL | ArrayBuffer | ArrayBufferView;

export interface Nearby3DOptions {
  container: HTMLElement;
  /** GLB URL or bytes. Defaults to the included Space Needle sample. */
  model?: ModelSource;
  /** Image shown while the model loads. */
  poster?: string;
  /** Accessible label for the viewer. */
  label?: string;
  onViewChange?(view: { yaw: number; elevation: number }): void;
  signal?: AbortSignal;
}

export interface Nearby3DViewer {
  /** Rotate to a yaw and elevation in radians. `notify` (default true) calls onViewChange. */
  setView(yaw: number, elevation: number, notify?: boolean): void;
  reset(): void;
  replace(bytes: ArrayBuffer | ArrayBufferView, options?: { signal?: AbortSignal }): Promise<void>;
  dispose(): void;
}

export function createNearby3D(options: Nearby3DOptions): Promise<Nearby3DViewer>;
export const seattleModelUrl: string;
export const seattlePreviewUrl: string;
export const goldenGatePreviewUrl: string;
