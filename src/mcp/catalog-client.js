import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { generation, recordGeneration, span } from '../integrations/telemetry.js';
import { models } from '../config.js';

import { GET_RECIPES_TOOL_NAME, SEARCH_RECIPES_TOOL_NAME } from './catalog-contract.js';

const CLIENT_NAME = 'tasty-ai';
const CLIENT_VERSION = '1.0.0';
const MCP_PROTOCOL_VERSION = '2026-07-28';
const TOOL_CALL_TIMEOUT_MS = 65_000;
const CATALOG_ENV_KEYS = ['OPENROUTER_API_KEY', 'QDRANT_URL', 'DATA_DIR'];

export function createLazyCatalogClient() {
	let connection;

	function connect() {
		connection ??= talkToCatalog().catch((error) => {
			connection = undefined;
			throw error;
		});
		return connection;
	}

	return {
		search: async (args) => (await connect()).search(args),
		get: async (ids) => (await connect()).get(ids),
		close: async () => (await connection)?.close(),
	};
}

export async function talkToCatalog(
	transport = new StdioClientTransport({
		command: process.execPath,
		args: [fileURLToPath(new URL('./mcp-process.js', import.meta.url))],
		env: Object.fromEntries(
			CATALOG_ENV_KEYS.filter((key) => process.env[key] !== undefined).map((key) => [
				key,
				process.env[key],
			]),
		),
		stderr: 'inherit',
	}),
) {
	const client = new Client(
		{ name: CLIENT_NAME, version: CLIENT_VERSION },
		{ versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSION } } },
	);
	await client.connect(transport);
	async function call(name, args) {
		return span(`mcp.${name}`, async (observation) => {
			const reply = await client.callTool(
				{ name, arguments: args },
				{
					timeout: TOOL_CALL_TIMEOUT_MS,
				},
			);
			if (reply.isError || !reply.structuredContent) throw new Error(`Catalog tool ${name} failed`);
			const { recipes, embeddingUsage, embeddingStartedAt, embeddingFinishedAt } =
				reply.structuredContent;
			if (name === SEARCH_RECIPES_TOOL_NAME && Number.isFinite(embeddingStartedAt)) {
				await generation(
					'search_query_embedding',
					() =>
						recordGeneration({
							model: models.embedding,
							usage: embeddingUsage,
							latencyMs: embeddingFinishedAt - embeddingStartedAt,
						}),
					new Date(embeddingStartedAt),
				);
			}
			observation.update({
				output: recipes.map(({ id, title, times }) => ({ id, title, times })),
				metadata: { recipeIds: recipes.map(({ id }) => id), results: recipes.length },
			});
			return recipes;
		}, { input: args });
	}
	return {
		search: (args) => call(SEARCH_RECIPES_TOOL_NAME, args),
		get: (ids) => call(GET_RECIPES_TOOL_NAME, { ids }),
		close: () => client.close(),
	};
}
