/**
 * Bundles the clay maker (frontend/lib/clay/maker) into frontend/lib/clay/built.
 *
 * The built files are committed, because the package installs straight from GitHub and must work without a build step.
 * worker.js holds the same code as a string: bundlers move files around, so a worker started from a string is the one form
 * that works in every one of them. scan.js is a second worker, which reads laser scans. It carries a WebAssembly unpacker,
 * so it is a file of its own that loads only when a page asks for a scan.
 * Run `npm run build:clay` after a change in maker/. `npm test` fails if you forget.
 *
 * Do not name the npm script "build" or "prepare": npm would then install every dev dependency for each person who installs from GitHub.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import opentype from "opentype.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const nodeModules = `${root}node_modules/`;
const FONT = "@fontsource/bagel-fat-one";
// The outlines in maker/logos.js come from these collections. Their license covers the drawings. The logos themselves are trademarks of their owners.
const LOGOS = `Outlines of company logos, from theSVG, brands-logo, @xsolla/xui-logos-brand and custom-brand-icons (MIT, the same text as above)

Copyright (c) 2025 thesvg.org
Copyright (c) 2026 Leonel Ngoya (ln-dev7)
Copyright (c) Xsolla
Copyright (c) Emanuele (elax46)

The license covers the drawings. Each logo is a trademark of its owner, who does not endorse this project.
`;
// Every library that ends up inside the built files.
const INCLUDED = ["meshoptimizer", "polyclip-ts", "bignumber.js", "splaytree-ts", "pmtiles", "fflate", "@mapbox/vector-tile", "@mapbox/point-geometry", "pbf", "laz-perf"];
// laz-perf comes from npm without its license file, so a copy from its repository is kept here.
const LICENSES = fileURLToPath(new URL("./licenses/", import.meta.url));

/**
 * The outlines of the letters on the base, read once here so the package needs no font reader.
 * { em, letters: { A: [width, "M12 0L…"] }, kern: { AV: -40 } }
 */
function outlines() {
  const file = fs.readFileSync(`${nodeModules}${FONT}/files/bagel-fat-one-latin-400-normal.woff`);
  const font = opentype.parse(new Uint8Array(file).buffer);
  const glyphs = new Map();
  for (let code = 32; code < 0x2200; code++) {
    const glyph = font.charToGlyph(String.fromCharCode(code));
    if (glyph.index) glyphs.set(String.fromCharCode(code), glyph);
  }
  const data = { em: font.unitsPerEm, letters: {}, kern: {} };
  for (const [letter, glyph] of glyphs) {
    const path = glyph.getPath(0, 0, font.unitsPerEm).commands
      .map(({ type, x1, y1, x2, y2, x, y }) => type + [x1, y1, x2, y2, x, y].filter(value => value !== undefined).join(" ")).join("");
    data.letters[letter] = [glyph.advanceWidth, path];
    for (const [next, other] of glyphs) {
      const kern = font.getKerningValue(glyph, other);
      if (kern) data.kern[letter + next] = kern;
    }
  }
  return data;
}
const letters = {
  name: "letters",
  setup(b) {
    b.onResolve({ filter: /^nearby3d:letters$/ }, () => ({ path: "letters", namespace: "letters" }));
    b.onLoad({ filter: /.*/, namespace: "letters" }, () => ({ contents: JSON.stringify(outlines()), loader: "json" }));
  },
};
/** The unpacker of laser scans is WebAssembly. Its bytes travel inside the worker's own text, so no page has to know where a second file lies. */
const LAZ = `${nodeModules}laz-perf/lib/worker/`;
const laz = {
  name: "laz",
  setup(b) {
    b.onResolve({ filter: /^nearby3d:laz$/ }, () => ({ path: `${LAZ}laz-perf.wasm` }));
    b.onResolve({ filter: /^laz-perf$/ }, () => ({ path: `${LAZ}index.js` })); // the form of it that is made for a worker
  },
};
/** The soft light is written in AssemblyScript (maker/light.ts). It becomes 4 KB of WebAssembly, which travels inside the maker's own text. */
const light = {
  name: "light",
  setup(b) {
    b.onResolve({ filter: /^nearby3d:light$/ }, () => ({ path: "light", namespace: "light" }));
    b.onLoad({ filter: /.*/, namespace: "light" }, async () => ({ contents: await (compiled ||= compile()), loader: "binary" }));
  },
};
let compiled;
async function compile() {
  const { default: asc } = await import("assemblyscript/asc");
  let binary, said = "";
  const { error } = await asc.main(["light.ts", "--outFile", "light.wasm", "-O3", "--noAssert", "--runtime", "stub", "--enable", "simd"], {
    readFile: (name, folder) => (name === "light.ts" ? fs.readFileSync(`${root}frontend/lib/clay/maker/light.ts`, "utf8") : null),
    writeFile: (name, contents) => { binary = contents; },
    listFiles: () => [],
    stderr: { write: text => { said += text; } },
  });
  if (error) throw new Error(`maker/light.ts: ${error.message}\n${said}`);
  return binary;
}
const bundle = async (entry, format) => {
  const result = await build({
    entryPoints: [`${root}frontend/lib/clay/maker/${entry}`], bundle: true, write: false, metafile: true, format,
    minify: true, target: "es2022", platform: "browser", legalComments: "none", logLevel: "error", plugins: [letters, light, laz], loader: { ".wasm": "binary" },
  });
  return { code: result.outputFiles[0].text, inputs: Object.keys(result.metafile.inputs) };
};

/** The built files as { name: text }. */
export async function buildClay() {
  const [maker, worker, scan] = await Promise.all([bundle("engine.js", "esm"), bundle("worker.js", "iife"), bundle("scan-worker.js", "iife")]);
  const used = new Set([maker, worker, scan].flatMap(({ inputs }) => inputs).flatMap(path => path.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1] ?? []));
  for (const name of used) if (!INCLUDED.includes(name)) throw new Error(`Add ${name} to INCLUDED in build-clay.mjs, so its license ships with it.`);
  const note = "// Built by scripts/build-clay.mjs from ../maker. Do not edit. Licenses: LICENSES.txt\n";
  const license = name => {
    const folder = `${nodeModules}${name}/`;
    const file = fs.readdirSync(folder).find(entry => /^licen[cs]e/i.test(entry)), kept = `${LICENSES}${name}.txt`;
    const { version, license: kind } = JSON.parse(fs.readFileSync(`${folder}package.json`, "utf8"));
    const text = file ? fs.readFileSync(folder + file, "utf8") : fs.existsSync(kept) ? fs.readFileSync(kept, "utf8") : "See the package's own repository.";
    return `${name} ${version} (${kind})\n\n${text.trim()}\n`;
  };
  return {
    "maker.js": note + maker.code,
    "worker.js": `${note}export default ${JSON.stringify(worker.code)};\n`,
    "scan.js": `${note}export default ${JSON.stringify(scan.code)};\n`,
    "LICENSES.txt": `The built clay maker includes these libraries and one font.\n\n${[...[...INCLUDED.filter(name => used.has(name)), FONT].map(license), LOGOS].join(`\n${"-".repeat(72)}\n\n`)}`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = `${root}frontend/lib/clay/built/`;
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(await buildClay())) {
    fs.writeFileSync(folder + name, text);
    console.log(name, `${(text.length / 1024).toFixed(0)} KB`);
  }
}
