import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { recipeSummary } from '../../src/catalog/recipes.js';
import { createCatalogServer } from '../../src/mcp/catalog-mcp.js';
import { recipes } from '../fixtures.js';

serveStdio(() =>
	createCatalogServer({
		lookup: (id) => recipes.find((recipe) => recipe.id === id),
		search: async ({ limit }) => ({ recipes: recipes.slice(0, limit).map(recipeSummary) }),
	}),
);
