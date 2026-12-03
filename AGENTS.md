# Nearby3D

Nearby3D is a playful toolkit for adding place-inspired 3D objects to apps, social experiences, and games. Keep its reusable browser package independent from the optional generation backend.

Write public documentation for developers integrating the package: capabilities, installation, composable APIs, examples, and provider configuration. Keep conversation history and owner-specific account reassurances out of product copy.

- Keep provider keys server-side. Never copy `.env`, Railway credentials, visitor coordinates, raw route histories, or private runtime data into Git.
- The demo starts with the saved Seattle sample, then resolves submitted places or opt-in location to mapped polygons and clay-style GLBs. Preserve the full working flow; never substitute a saved sample for a failed lookup. Distinguish map-derived geometry from photo reconstruction.
- Keep the distinction between a real rotatable mesh and a flat render.
- Match a specific business by place ID, address, coordinates, and verified reference imagery, never by chain name alone.
- Google Maps/Earth imagery is not an authorized reconstruction input merely because attribution is present. See `docs/walking-mode.md`.
- Location and camera access are separate, opt-in capabilities. No background route collection by default.
- Preserve paid-request deduplication, durable budgets, and no automatic retries after uncertain paid POSTs.
- Use a branch/PR for repository changes. Do not deploy or change repository visibility without user authorization.
- Do not merge pull requests without explicit user approval.
- Commits are authored by Dakota Radigan. No AI co-author trailers.

Checks: `python -m unittest discover -s tests -t .` and `npm test`.
