import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlaceService } from "./server.js";

/** Returns a handler that resolves `true` when it served `/api/places`. */
export function createPlacesHandler(options: { service: PlaceService }): (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
