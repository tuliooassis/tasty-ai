# 01 Catalog and MCP

**Goal.** Recommend real RecipeNLG dishes from a repeatable, budgeted search index. Preserve enough provenance to verify each result.

## Requirements and acceptance criteria

| ID | Requirement | Given / when / then |
| --- | --- | --- |
| CAT-01 | Stream the pinned CSV into SQLite in transactions of 1,000 input rows. Keep source row, category, link, and ordered ingredients and directions. Report reads, inserts, duplicates, and rejects. | Given a quoted multiline direction, the imported recipe preserves its text and position. A row with an invalid ingredient array counts as a reject. A missing required header stops the import before inserts. |
| CAT-02 | Derive the recipe ID from normalized title, ordered ingredients, and ordered directions. | Two records with identical normalized content share one ID. A second import leaves the recipe count unchanged and reports duplicate rows. |
| CAT-03 | Seed up to 1,000 recipes per source category and up to 500 theme candidates, deduplicated by ID. Upload batches of up to 128 vectors. Default indexing budget is $1. | If the next batch exceeds the available estimate, it stays queued. If Qdrant fails after embeddings are saved, a rerun uploads those vectors without buying them again. Recreating the collection can reuse the local cache. |
| CAT-04 | Expose read-only `search_recipes(query, filters, limit)` and `get_recipes(ids)` over stdio. Search returns ranked summaries. Lookup returns existing recipes in input order. | A blank query or limit outside 1–12 fails tool validation. Lookup omits unknown IDs. Every returned record has a catalog ID. |
| CAT-05 | Compare explicit times only when both dishes have one duration of the same kind. A hard total-time limit requires a stated total. Use ingredients for qualitative lower-carb preferences. | “Bake for 20 minutes” and “bake for 35 minutes” are comparable step times. A 30-minute total limit excludes a recipe with only a 20-minute baking step. A request for grams per serving reports unavailable data. |

The import source is [the pinned RecipeNLG revision](https://huggingface.co/datasets/Mahimas/recipenlg/tree/38412addeaba309879c96f3129c47cb2f3d53791). Search filters accept a positive integer `maxMinutes` or `null`, plus `include` and `exclude` ingredient phrase lists. Phrase matching is based on catalog text.

## Decision rationale

- SQLite supports local row-by-ID lookups and repeatable imports. Qdrant adds semantic search and numeric filters. It also adds a service to run and initially covers only the indexed subset.
- A small, reproducible seed limits paid setup and includes the demo themes. This favors those themes, so the demo cannot establish broad catalog coverage. Keeping vectors on disk costs storage and protects paid work after failed uploads.
- Read-only MCP gives the agent a small validated interface that clients can test independently. Import, indexing, and session state live outside that interface.

## Change and verification record

The initial outline established a pinned import, incremental indexing, and the MCP boundary. The actual CSV had a blank first header cell, while the viewer labels it `Unnamed: 0`. The importer accepts both. Inspection also uncovered the lack of structured time and nutrition fields, which drove the evidence rules. Uploaded vectors were retained to support collection rebuilds.

The full import persisted 2,231,142 recipes. [Catalog tests](../test/catalog.test.js) cover parsing, reimports, timing, and MCP validation. A smoke test verified Qdrant retrieval and filtering with synthetic vectors. Paid indexing and live ranking quality require separate verification.

The MCP upgrade pins the app client to protocol `2026-07-28`. The fixture-backed stdio test now exercises both catalog tools over that revision. A separate check against the real recipe database verified lookup with both `2026-07-28` and `2025-11-25` clients.
