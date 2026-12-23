# Development

```sh
npm install
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

The Python tests need the packages in `requirements.txt`.

After a change in `frontend/lib/clay/maker`, run `npm run build:clay`. A test fails if the built files are old.

`npm run check:live` checks four public-location queries for the [map shapes](integration.md) through lookup, mesh generation, and GLB parsing. It needs network access to the configured map providers.
