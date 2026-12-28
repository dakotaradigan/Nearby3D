import type { ClayPlaceData } from "./clay.js";

/** Ready-made places. They need no map lookup. */
type ReadyPlace = ClayPlaceData & { name: string; paper: string; base: string };

export const spaceNeedle: ReadyPlace;
export const pikePlaceMarket: ReadyPlace;
export const smithTower: ReadyPlace;
export const dicksDriveIn: ReadyPlace;
export const helsinkiCathedral: ReadyPlace;
export const annankatu24: ReadyPlace;
export const helsinginPystygrilli: ReadyPlace;
export const goldenGateBridge: ReadyPlace;
export const statueOfLiberty: ReadyPlace;
