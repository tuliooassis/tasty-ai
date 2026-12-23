import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { recipeDbPath } from '../config.js';
import { createCatalogServer } from './catalog-mcp.js';
import { createOpenRouter } from '../integrations/openrouter.js';
import { indexedRecipeFilter, openCatalog, recipeLookup } from '../catalog/recipe-store.js';
import { qdrant, searchCatalog } from '../catalog/vector-catalog.js';

const db = openCatalog(recipeDbPath, { readOnly: true });
const lookup = recipeLookup(db);
const search = searchCatalog(qdrant(), createOpenRouter(), lookup, indexedRecipeFilter(db));

serveStdio(() => createCatalogServer({ lookup, search }));
