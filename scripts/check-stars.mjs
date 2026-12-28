/** Opt-in check with the public map: does each star of the world map stand on its landmark? A star next to it gives nothing to mold. */
import { findBuildings, LANDMARKS } from "nearby3d/clay";
import { landmarkIn } from "../frontend/lib/clay/landmarks.js";

const waiting = [...LANDMARKS], wrong = [];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let star; (star = waiting.shift()); )
    try {
      const { buildings } = await findBuildings({ ...star, accuracy: 0 });
      if (!landmarkIn(buildings)) wrong.push(`${star.name}: the closest thing is ${buildings[0] ? `${buildings[0].distance} m away` : "out of reach"}`);
    } catch (error) {
      wrong.push(`${star.name}: ${error.message}`);
    }
}));
console.log(wrong.length ? wrong.join("\n") : `All ${LANDMARKS.length} stars stand on their landmarks.`);
process.exitCode = wrong.length ? 1 : 0;
