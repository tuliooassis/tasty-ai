import { McpServer } from '@modelcontextprotocol/server';
import { getRecipesTool } from './tools/get-recipes.js';
import { searchRecipesTool } from './tools/search-recipes.js';

const SERVER_NAME = 'tasty-recipe-catalog';
const SERVER_VERSION = '1.0.0';

export function createCatalogServer({ search, lookup }) {
	const tools = [searchRecipesTool(search), getRecipesTool(lookup)];

	const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
	for (const { name, options, execute } of tools) {
		server.registerTool(name, options, async (args) => {
			const data = await execute(args);
			return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
		});
	}
	return server;
}
