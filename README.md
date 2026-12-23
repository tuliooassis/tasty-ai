# TastyAI

> [!IMPORTANT]
> **Demo for evaluators**
>
> See recipe discovery, follow-up requests, and the final dish in the recorded walkthrough. [Watch on YouTube](https://youtu.be/tVHUw8hwH4M)

A JavaScript recipe assistant backed by RecipeNLG. It keeps track of earlier suggestions, compares source recipe details, and generates a dish image when you choose a recipe.

## Where to find things

| Folder | What lives there |
| --- | --- |
| [`src/client/`](src/client/) | Browser chat HTML, CSS, JavaScript, and translations |
| [`src/api/`](src/api/) | Express startup, browser asset serving, and chat API routes |
| [`src/mcp/`](src/mcp/) | Recipe MCP server, stdio client, and subprocess entry point |
| [`src/mcp/tools/`](src/mcp/tools/) | One file per MCP tool, with its input schema and handler |
| [`src/chat/`](src/chat/) | The graph in `assistant.js`, plus separate routing, search, reply, and final recipe modules |
| [`src/catalog/`](src/catalog/) | Recipe rules, SQLite persistence in `recipe-store.js`, import, and Qdrant search |
| [`src/mcp/catalog-contract.js`](src/mcp/catalog-contract.js) | Shared MCP tool names and input schemas |
| [`src/integrations/`](src/integrations/) | OpenRouter requests, image caching, and Langfuse traces |
| [`scripts/`](scripts/) | Catalog import and indexing commands, plus graph export |
| [`evals/`](evals/) and [`test/`](test/) | Live model evaluations and automated regression tests |
| [`docs/`](docs/) and [`specs/`](specs/) | Architecture, demo walkthrough, and acceptance criteria |

Local runtime files live in `data/`. The live evaluation report is written to `artifacts/`.

`npm start` runs the API. It serves the client on the same port and starts the MCP subprocess on the first catalog call. It prints chat, graph, MCP, and model traces to the terminal, including chat messages and model responses. Configure Langfuse to export the same traces there.

## Local setup

Use Node.js 22 and npm. Copy `.env.example` to `.env` and set your OpenRouter key. Set both Langfuse keys to export traces and run live evaluations. Keep the OpenRouter key inside the course budget.

```sh
npm ci
docker compose up -d
npm run import -- data/RecipeNLG.csv
npm run index:recipes
npm start
```

Download `RecipeNLG.csv` from the [pinned RecipeNLG mirror](https://huggingface.co/datasets/Mahimas/recipenlg/tree/38412addeaba309879c96f3129c47cb2f3d53791) and save it in `data/` before importing. The [RecipeNLG terms](https://recipenlg.cs.put.poznan.pl/dataset) describe educational and non-commercial use. Keep the CSV and the generated databases local. The chat opens at `http://127.0.0.1:3000`.

- The import reads the first 100,000 CSV rows by default. Pass a different row limit with `npm run import -- data/RecipeNLG.csv 50000`.
- `npm test` runs fixture-backed checks and needs no service credentials.
- `npm run eval:live` runs real Spanish, English, and Portuguese conversations and writes `artifacts/live-eval.json`.
- `npm run graph` prints the orchestration graph in Mermaid format.
- `npm run index:recipes -- 1000` adds up to 1,000 more recipes to the index queue. The indexer uses a $1 default cap. Change it with `INDEX_BUDGET_USD`.

See [architecture](docs/ARCHITECTURE.md), the [development specs](specs/), and the [demo walkthrough](docs/DEMO.md).
