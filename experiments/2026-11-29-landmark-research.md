# Private Jev landmark test — 98038 and 98074

Tested November 29, 2026 using the existing Railway Google and TypeSafe credentials, referenced inside a temporary function. No credential values were read or printed. No public URL, homepage changes, or 3D generation.

| ZIP | Nearest Google match | Best candidate under the experimental scoring rule | Distance from ZIP center | Visual suitability / 3 | Local-recognition evidence / 3 |
| --- | --- | --- | --- | --- | --- |
| 98038 | Johnny Lazor Hobart Field | The Hobart Yellow Submarine | 1.09 km / 0.68 mi | 2.85 | 2.26 |
| 98074 | East Sammamish Park | Pine Lake Park | 3.80 km / 2.36 mi | 1.19 | 2.66 |

Pine Lake Park is in adjacent ZIP 98075, within Sammamish; it is a nearby suggestion for 98074 rather than a location inside that ZIP. Distances use the ZIP centroid, not a visitor's address.

The initial choice prompt favored “need more evidence” for both ZIPs. The nearest ten results had no Google editorial descriptions. Adding a popularity search brought in larger destinations in neighboring cities. A city-specific Google Text Search produced more locally relevant candidates.

The last pass scored each candidate independently with Jev 1.14.0. The experimental ranking combined 45% visual suitability, 45% local-recognition evidence, and 10% proximity. These are exploratory weights, not validated recognition probabilities. It is therefore more precise to say “highest-ranked using Jev scores” than to say Jev made an unconditional selection.

The Yellow Submarine passed the experimental threshold for a visual review. Pine Lake Park did not: its local relevance was supported, but its exact visual features still need reference material. No model should be generated on the assumption that these text scores establish a faithful appearance.

Jev took 125 ms for 98038 and 106 ms for 98074 in the final pass. Google lookup took 446 ms and 349 ms, respectively. These are single observations, not latency guarantees.

Source notes were manually researched and attached only to matching Google-verified places. This experiment does not implement automatic retrieval, photograph analysis, caching, or an end-to-end public feature. The earlier direct-choice tests and raw ranking data are preserved in the private workspace archive; raw provider responses are not application fixtures.

Sources used for the two top candidates:
- [Yellow Submarine — Roadside America](https://www.roadsideamerica.com/tip/45426): physical roadside sculpture documented in visitor reports.
- [Pine Lake Park — City of Sammamish](https://www.sammamish.us/our-community/recreation/parks-trails/pine-lake-park/): wooded waterfront park, beach, dock, and local prominence.

Recommended next implementation: city-aware Google candidate retrieval → sourced descriptions → Jev suitability scoring → visual reference check for the selected feature → 3D generator. Keep a low-evidence fallback and a small “try another” option.
