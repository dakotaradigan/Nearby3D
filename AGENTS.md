# Nearby in 3D

This is a standalone experimental project, extracted from Dakota Radigan's portfolio. Do not change or deploy the portfolio while working here.

- Keep provider keys server-side. Never copy `.env`, Railway credentials, visitor coordinates, raw route histories, or private runtime data into Git.
- The default demo is the saved Seattle model. Be explicit when generation, walking mode, imagery matching, or photo capture is not available.
- Keep the distinction between a real rotatable mesh and a flat render.
- Match a specific business by place ID, address, coordinates, and verified reference imagery, never by chain name alone.
- Google Maps/Earth imagery is not an authorized reconstruction input merely because attribution is present. See `docs/walking-mode.md`.
- Location and camera access are separate, opt-in capabilities. No background route collection by default.
- Preserve paid-request deduplication, durable budgets, and no automatic retries after uncertain paid POSTs.
- Use a branch/PR for changes after the initial extraction. Do not deploy or make this private repository public without user authorization.
- Commits are authored by Dakota Radigan. No AI co-author trailers.

Checks: `python -m unittest discover -s tests -t .` and `node frontend/tests/clay-showcase.test.cjs`.
