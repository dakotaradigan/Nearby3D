# Development

```sh
npm install
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

The Python tests need the packages in `requirements.txt`.

After a change in `frontend/lib/clay/maker`, run `npm run build:clay`. A test fails if the built files are old. The soft light in `maker/light.ts` is AssemblyScript, which the same command turns into WebAssembly.

`npm run build:world` makes `world.js` and `towns.js` in `frontend/lib/clay` again, with the coasts and the town names.

`npm run build:scans` makes `surveys.js` in `frontend/lib/clay` again: the outlines of the public laser surveys of the USA, which the [reader of scans](clay.md#real-shapes-from-laser-scans) uses to find the survey for a position. It needs network access. The stores get new surveys a few times a year, and an old list only misses those.

`npm run check:live` checks four public-location queries for the [map shapes](integration.md) through lookup, mesh generation, and GLB parsing. It needs network access to the configured map providers.

`npm run check:stars` asks the public map about each star of the world map, and names the stars that do not stand on their landmarks. Run it after a change in `frontend/lib/clay/landmarks.js`.

## Put the demo on a website

The home page of the demo needs no server of its own. GitHub Pages can serve it:

1. Open **Settings > Pages**, and choose **GitHub Actions** as the source.
2. Open **Actions > Site**, and select **Run workflow**.

The workflow, `.github/workflows/site.yml`, never runs by itself. It publishes the home page and the files that it uses. Each version goes in a folder of its own, so a browser never joins old files to new ones, and the last versions stay for pages that are still open. A phone can bring a tab back from its cache without asking the site, so an old page can stay in use for hours and look fine. For that reason the home page asks the site for its newest version when it loads and when a person comes back to it, and then goes to an address with `?v=` and the new folder, which no cache can answer. It shows its version at the bottom of every screen. A page from before 0.9.1 has no such check: it needs one reload by hand. The older map page and studio need a server, so they are not included.

For address suggestions as on a checkout page, the page can use Mapbox. Make a public token, which starts with `pk.`, and tie it to the address of the site without a path, such as `https://name.github.io`. Add it under **Settings > Secrets and variables > Actions > Variables** as `MAPBOX_TOKEN`, and run the workflow again. The workflow puts it in the page, so it stays out of the repository. Without it, the page uses the free search only. On a computer, set the environment variable `MAPBOX_TOKEN` for `scripts/build-site.mjs`.

Any other host works too: `node scripts/build-site.mjs site` collects the same files from the last commit in the folder `site`. Copy them to an HTTPS address. Browsers share a location only with HTTPS pages and localhost.
