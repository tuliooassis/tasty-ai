# TastyAI architecture

TastyAI has two flows. Catalog setup imports RecipeNLG into SQLite and builds a search index in Qdrant. At runtime, the browser sends chat turns to Express, and LangGraph uses that catalog to find, compare, and present recipes.

```mermaid
---
config:
  look: handDrawn
---
flowchart LR
    Browser["Browser chat"] --> Router{"LangGraph<br/>orchestrator"}
    Router -->|Discover or refine| Agent{"Recipe<br/>search agent"}
    Agent -->|Search or look up| Tools["MCP catalog tools<br/>search_recipes · get_recipes"]
    Tools -.->|Recipe evidence| Agent
    Tools --> Index[("Qdrant vector index")]
    Tools --> Recipes[("SQLite recipe records")]
    Router -->|User selects a recipe| Dish["Selected recipe<br/>and dish image"]

    Prompts["System prompts<br/>Routing and evidence rules"] -.-> Router
    State["Conversation state<br/>Language, filters, latest shortlist"] -.-> Router
    Profile["Saved preferences<br/>Explicitly remembered across chats"] -.-> Router

    classDef prompt fill:#fef2f2,stroke:#b42318,color:#912018
    classDef memory fill:#eff6ff,stroke:#1d4ed8,color:#1e3a8a
    class Prompts prompt
    class State,Profile memory
```

## Request flow

| Runtime | Entry point | Connection |
| --- | --- | --- |
| Browser client | [`src/client/index.html`](../src/client/index.html) | Sends chat requests to the API over HTTP |
| Express API | [`src/api/server.js`](../src/api/server.js) | Serves the client and runs LangGraph in the API process |
| Recipe MCP server | [`src/mcp/mcp-process.js`](../src/mcp/mcp-process.js) | Starts on the first catalog call and communicates with the API over stdin and stdout |

```mermaid
flowchart TB
    Browser["Browser chat"] -->|POST /api/chat| API

    subgraph App ["Express API process"]
        API["Validate message and resolve browser profile"] --> Graph["LangGraph assistant"]
        Graph <--> Checkpoints[("SQLite conversation checkpoints")]
        Graph <--> Profiles[("SQLite browser profiles")]
        Graph --> Client["MCP client"]
        Graph <--> Images[("Local image cache")]
        API -->|Serve /images| Images
    end

    subgraph Catalog ["Catalog subprocess"]
        Server["Read-only MCP server"] --> Search["search_recipes"]
        Server --> Lookup["get_recipes"]
    end

    Client <-->|MCP over stdin and stdout| Server
    Search -->|Vector search| Qdrant[("Qdrant recipe index")]
    Search -->|Read matching records| Recipes[("SQLite recipes")]
    Lookup -->|Read by ID| Recipes
    Graph -->|Chat and image requests| OpenRouter["OpenRouter"]
    Search -->|Query embedding| OpenRouter
    Graph -.->|Turn and graph spans| Langfuse["Langfuse"]
    Client -.->|Tool and embedding spans| Langfuse
```

### API entry points

The [server](../src/api/server.js) starts the API and wires up its dependencies. The [Express app](../src/api/http-app.js) serves browser files, registers the routes, and handles request errors.

| Request | Behavior |
| --- | --- |
| `GET /api/health` | Returns `{ "ready": true }` when the OpenRouter key and local recipe database are present. |
| `POST /api/chat` | Accepts `message` and an optional `threadId`. The [chat route](../src/api/chat-route.js) validates the request, finds the browser profile, checks thread ownership, and calls the chat service. |

Send `{ "message": "Quiero una cena rápida" }` to start a thread. Send the returned `threadId` with the next message to continue it. The browser automatically keeps the profile cookie that ties the thread to that browser.

The [chat service](../src/chat/chat-service.js) runs the graph with the thread ID as its SQLite checkpoint key. Each checkpoint holds the first language, cumulative request, current filters, ordered shortlist, selected recipe, and the last six exchanges. The shortlist order resolves references such as “the first one.” The browser keeps a copy of the displayed conversation in session storage for page reloads. An explicit memory request can save or clear a preference in the SQLite browser profile, which new threads use as a default.

### Inside a chat turn

```mermaid
flowchart LR
    start(["User message"]) --> orchestrator["orchestrator"]
    orchestrator -->|Discover| search_agent["search_agent"]
    search_agent -->|Search or look up recipes| catalog_tool["catalog_tool"]
    catalog_tool -->|Return evidence| search_agent
    search_agent -->|Finish| respond["respond"]
    orchestrator -->|Compare or write a reply| respond
    orchestrator -->|Select recipe or retry image| final_recipe["final_recipe"]
    final_recipe --> dish_image["dish_image"]
    respond --> save_turn["save_turn"]
    dish_image --> save_turn
    save_turn --> finish(["Chat response"])
```

- **Discover or refine.** The specialist can revise its semantic query, look up IDs already found during the turn, or finish. A discovery turn allows up to three specialist tool calls, and each search requests up to eight results. The reply node checks the chosen candidates against the active time and ingredient filters and returns up to three options. [Search loop](../src/chat/recipe-search.js) · [Reply node](../src/chat/reply.js)
- **Compare.** The reply node looks up the referenced recipes from the latest shortlist and calculates comparable durations from source evidence. A numeric comparison requires one explicit duration of the same kind in each recipe. The reply can also discuss ingredient differences and explain missing evidence. [Reply node](../src/chat/reply.js) · [Time extraction and comparison](../src/catalog/recipes.js)
- **Select.** The final recipe node retrieves the selected record and localizes its ingredients and directions using a structured response. It protects quantities and units with placeholders and falls back to the original line if validation fails. The image node uses a local cache keyed by recipe ID, model, and prompt version, or calls OpenRouter on a cache miss. If generation fails, the response still includes the recipe and the browser offers an image retry. [Final recipe](../src/chat/final-recipe.js) · [Image cache](../src/integrations/images.js)
- **Save.** The final node records the updated context and builds the API response, including the reply, options or final recipe, and routing diagnostics. Run `npm run graph` to export the current graph directly from the code. [Graph definition](../src/chat/assistant.js) · [State update](../src/chat/conversation.js)

## MCP catalog tools

The API starts the catalog subprocess on the first tool call. The app's client pins MCP protocol `2026-07-28` through the v2 JavaScript SDK. The subprocess opens the recipe database read-only and also accepts legacy MCP handshakes from compatible clients. Both tools validate their inputs and return a structured `recipes` array. [MCP client](../src/mcp/catalog-client.js) · [Tool server](../src/mcp/catalog-mcp.js) · [Shared schemas](../src/mcp/catalog-contract.js)

| Tool | Inputs | Behavior and output |
| --- | --- | --- |
| `search_recipes` | `query` (1–500 characters after trimming), `filters`, and `limit` (1–12) | Embeds the query through OpenRouter and ranks candidates by cosine similarity in Qdrant. It applies `maxMinutes` in Qdrant when supplied, then loads the candidates from SQLite and checks the explicit filters. Returns ranked summaries with IDs, titles, ingredients, timing evidence, and source links where available. |
| `get_recipes` | `ids` (1–12 recipe IDs) | Reads full records directly from SQLite in the caller's requested order and skips unknown IDs. Full records include ordered directions and source provenance. This path uses SQLite only. |

The `filters` object requires `maxMinutes`, `include`, and `exclude`. Use `null` for an unrestricted total time and empty arrays for unrestricted ingredients. `include` requires every listed phrase to occur in the ingredients. `exclude` rejects recipes containing any listed phrase. Each array accepts up to six phrases. [Filter schema](../src/catalog/search-filters.js) · [Filter matching](../src/catalog/recipes.js)

For example, the specialist could use these arguments for `search_recipes` when a user asks for a quick lemon chicken recipe without rice.

```json
{
  "query": "lemon chicken dinner",
  "filters": { "maxMinutes": 30, "include": ["chicken"], "exclude": ["rice"] },
  "limit": 8
}
```

The time filter requires an explicitly stated total of 30 minutes or less. A recipe with a 20-minute baking step alone provides no qualifying total.

## Data and models

```mermaid
flowchart LR
    CSV["Pinned RecipeNLG CSV"] --> Import["npm run import"]
    Import --> Recipes[("SQLite recipe records")]
    Recipes --> Indexer["npm run index:recipes"]
    Indexer <-->|Recipe embeddings| OpenRouter["OpenRouter"]
    Indexer -->|Persist paid vectors first| Cache[("SQLite vector staging")]
    Cache -->|Upload vectors by recipe ID| Qdrant[("Qdrant recipe index")]
```

The importer streams the pinned CSV and commits every 1,000 input rows. It accepts either a blank first header cell or `Unnamed: 0` for the source row number and parses JSON arrays embedded in CSV fields. A deterministic ID derived from the normalized title, ingredients, and directions allows reimports to deduplicate records while preserving provenance. [Import entry point](../scripts/catalog/import.js) · [Catalog requirements](../specs/01-catalog.md)

The indexer queues a reproducible subset using source categories and themes that cover the demo and evaluation scenarios. It embeds the title, entities, and ingredients and persists paid vectors in SQLite before uploading them to Qdrant in batches of up to 128. Qdrant stores recipe IDs, vectors, and an optional `total_minutes` payload. After an interrupted upload, the indexer can retry with the saved vectors. [Indexing loop](../src/catalog/catalog-index.js) · [Qdrant collection and search](../src/catalog/vector-catalog.js)

The dataset contains no structured nutritional or total-time fields. The app stores explicit durations found in the directions and presents timed steps as steps. It uses ingredient examples to discuss qualitative carb preferences. A strict time limit applies only when a recipe explicitly states its total time.

| Task | OpenRouter model |
| --- | --- |
| Route turns, search, and localize | `google/gemini-2.5-flash-lite` |
| Embed recipe and search text | `openai/text-embedding-3-small` |
| Generate a dish image | `black-forest-labs/flux.2-klein-4b` |
| Evaluate language, continuity, and grounding | `openai/gpt-5-mini` |

## Observability and testing

With Langfuse configured, each turn emits a `chat.turn` trace grouped by thread ID. Child spans cover graph nodes, MCP tools, and model calls, with `search_query_embedding` nested under `mcp.search_recipes`. The trace metadata includes `action`, `specialistToolCalls`, and `revisedSearch`. Generations record latency, token counts, and cost when available. An OTLP/HTTP exporter sends the spans to Langfuse. [Trace metadata](../src/chat/chat-service.js) · [Telemetry exporter](../src/integrations/telemetry.js)

`npm test` uses deterministic inputs to check the MCP protocol over stdio, graph, persisted state, importer, comparison rules, and image cache. `npm run eval:live` captures actual trace IDs and combines deterministic checks with an LLM judge. Its JSON report includes case scores and whether any turn revised its search. [Evaluation requirements](../specs/04-evaluations-and-demo.md)

The default indexing allocation is $1. The overall $5 exercise budget reserves $2 for development and evaluations and $2 for rehearsal and recording. Use an OpenRouter key limit for the combined limit. Individual turns cap model output and catalog calls. Reopening a recipe uses the cached generated image.

## Design references

- [RecipeNLG paper and corpus](https://aclanthology.org/2020.inlg-1.4/)
- [Agent versus workflow patterns](https://www.anthropic.com/research/building-effective-agents)
- [LangGraph.js checkpointing](https://docs.langchain.com/oss/javascript/langgraph/persistence)
- [MCP v2 SDK and stdio transport](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio)
- [Langfuse through OpenTelemetry](https://langfuse.com/integrations/native/opentelemetry)
