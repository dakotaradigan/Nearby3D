/* The example app's home page. It uses only the package's public functions. */
import { createClayPlace, createLocationTracker, findBuildings } from "./lib/index.js";
import { annankatu24, dicksDriveIn, helsinginPystygrilli, helsinkiCathedral, pikePlaceMarket, smithTower, spaceNeedle } from "./lib/clay/places.js";

const $ = id => document.getElementById(id);
const status = $("clay-status"), near = $("clay-near"), nearChoices = $("clay-near-choices"), saves = [$("clay-picture"), $("clay-model")];
let view;

function button(text, run) {
  const node = Object.assign(document.createElement("button"), { type: "button", textContent: text });
  node.onclick = run;
  return node;
}

async function show(options, pressed) {
  for (const node of document.querySelectorAll(".clay-row [aria-pressed]")) node.setAttribute("aria-pressed", String(node === pressed));
  saves.forEach(save => { save.disabled = true; });
  try {
    if (view) await view.show(options);
    else view = await createClayPlace({ container: "#clay", ...options, onState: state => { status.textContent = state.message; } });
  } catch (error) {
    if (error.name !== "AbortError") status.textContent = error.message;
    return;
  }
  saves.forEach(save => { save.disabled = false; });
  const { fromMap, guessed, byHand } = view.current.facts;
  $("clay-facts").replaceChildren(...[["From the map", fromMap], ["Guessed", guessed], ["Made by hand", byHand]].flatMap(([title, list]) => list.length
    ? [Object.assign(document.createElement("dt"), { textContent: title }), ...list.map(text => Object.assign(document.createElement("dd"), { textContent: text }))] : []));
}

const choices = [spaceNeedle, pikePlaceMarket, smithTower, dicksDriveIn, helsinkiCathedral, annankatu24, helsinginPystygrilli].map(place => {
  const node = button(place.name, () => { nearChoices.hidden = true; show({ place }, node); });
  node.setAttribute("aria-pressed", "false");
  return node;
});
$("clay-choices").append(...choices);

const location = createLocationTracker({
  maxAccuracy: 100,
  onError: ({ message }) => { status.textContent = message; near.disabled = false; },
  async onLocation({ latitude, longitude, accuracy }) {
    try {
      const { buildings } = await findBuildings({ latitude, longitude, accuracy, limit: 3 });
      if (!buildings.length) throw new Error("The map shows no building near you.");
      nearChoices.replaceChildren(...buildings.map((building, i) => {
        const node = button(building.name || (i ? `Building ${building.distance} m away` : "Closest building"), () => show({ latitude, longitude, building: building.id }, node));
        node.setAttribute("aria-pressed", String(i === 0));
        return node;
      }));
      nearChoices.hidden = false;
      nearChoices.firstChild.click();
    } catch (error) { status.textContent = error.message; }
    near.disabled = false;
  },
});
near.onclick = () => { near.disabled = true; status.textContent = "Finding the buildings near you."; location.locate(); };

function save(blob, ending) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${view.current.name || "clay-place"}.${ending}` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$("clay-picture").onclick = async () => save(await view.toImage(), "png");
$("clay-model").onclick = async () => save(new Blob([await view.toGLB()], { type: "model/gltf-binary" }), "glb");

show({ place: spaceNeedle }, choices[0]);
