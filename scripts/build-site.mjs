// Collects the home page and the files that it uses in one folder, for a host of plain files such as GitHub Pages.
// Usage: node scripts/build-site.mjs <folder> [how many earlier versions stay]
// Each version has its own folder, so a browser never joins an old file from its cache to a new one.
// Earlier versions stay for pages that are still open, or that a browser still remembers.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** What the home page asks for, next to `index.html`. */
export const PARTS = ["clay-fronts.js", "clay-places.css", "clay-places.js", "fonts", "lib", "places", "vendor"];

/** The page, with every address in it inside the folder of its version. */
export const pageOf = (html, version) => html.replace("<head>", `<head>\n  <base href="./${version}/">`);

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 1 << 28 });

export function buildSite(folder, earlier = 3) {
  fs.mkdirSync(folder, { recursive: true });
  const versions = [];
  for (const commit of `${git("rev-list", "--first-parent", "-n", String(earlier + 1), "HEAD")}`.trim().split("\n")) {
    const version = `${git("rev-parse", "--short=12", `${commit}:frontend`)}`.trim(), target = path.join(folder, version);
    if (versions.includes(version)) continue;
    versions.push(version);
    const has = `${git("ls-tree", "--name-only", `${commit}:frontend`)}`.split("\n");
    fs.mkdirSync(target);
    execFileSync("tar", ["-x", "-C", target], { input: git("archive", `${commit}:frontend`, ...PARTS.filter(part => has.includes(part))) });
  }
  fs.writeFileSync(path.join(folder, "index.html"), pageOf(`${git("show", "HEAD:frontend/index.html")}`, versions[0]));
  return versions;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, earlier] = process.argv.slice(2);
  if (!folder) throw new Error("Name a folder: node scripts/build-site.mjs site");
  console.log(`${folder}: version ${buildSite(folder, earlier && Number(earlier)).join(", before it ")}`);
}
