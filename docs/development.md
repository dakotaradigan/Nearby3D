# Development

```sh
npm install
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

The Python tests need the packages in `requirements.txt`.

After a change in `frontend/lib/clay/maker`, run `npm run build:clay`. A test fails if the built files are old.

`npm run build:world` makes `world.js` and `towns.js` in `frontend/lib/clay` again, with the coasts and the town names.

`npm run check:live` checks four public-location queries for the [map shapes](integration.md) through lookup, mesh generation, and GLB parsing. It needs network access to the configured map providers.

## Put the demo on a website

The home page of the demo needs no server of its own. GitHub Pages can serve it:

1. Open **Settings > Pages**, and choose **GitHub Actions** as the source.
2. Open **Actions > Site**, and select **Run workflow**.

The workflow, `.github/workflows/site.yml`, never runs by itself. It publishes the home page and the files that it uses. Each version goes in a folder of its own, so a browser never joins old files to new ones, and the last versions stay for pages that are still open. The older map page and studio need a server, so they are not included.

Any other host works too: `node scripts/build-site.mjs site` collects the same files from the last commit in the folder `site`. Copy them to an HTTPS address. Browsers share a location only with HTTPS pages and localhost.
