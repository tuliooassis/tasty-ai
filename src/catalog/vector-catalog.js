import { QdrantClient } from '@qdrant/js-client-rest';
import { EMBEDDING_DIMENSIONS } from '../config.js';
import { matchesFilters, recipeSummary, shorterTiming } from './recipes.js';

export const collection = 'recipenlg_embedding_3_small';
export const TOTAL_MINUTES_PAYLOAD_KEY = 'total_minutes';

const DEFAULT_QDRANT_URL = 'http://127.0.0.1:6333';
const QDRANT_TIMEOUT_MS = 20_000;
const MAX_EMBEDDING_TEXT_LENGTH = 1400;
const MAX_VECTOR_CANDIDATES = 120;
const CANDIDATE_MULTIPLIER = 10;
export const qdrant = () =>
	new QdrantClient({ url: process.env.QDRANT_URL ?? DEFAULT_QDRANT_URL, timeout: QDRANT_TIMEOUT_MS });

export function embeddingText(recipe) {
	return [recipe.title, ...recipe.entities, ...recipe.ingredients]
		.join('\n')
		.slice(0, MAX_EMBEDDING_TEXT_LENGTH);
}

export async function initializeCollection(client) {
	if ((await client.collectionExists(collection)).exists) return false;

	await client.createCollection(collection, {
		vectors: { size: EMBEDDING_DIMENSIONS, distance: 'Cosine' },
	});
	await client.createPayloadIndex(collection, {
		field_name: TOTAL_MINUTES_PAYLOAD_KEY,
		field_schema: 'integer',
		wait: true,
	});
	return true;
}

export function searchCatalog(client, provider, lookup, filterIndexed) {
	return async ({ query, filters, limit, quickerThanIds }) => {
		const must = [];
		if (filters.maxMinutes != null) {
			must.push({ key: TOTAL_MINUTES_PAYLOAD_KEY, range: { lte: filters.maxMinutes } });
		}
		if (quickerThanIds !== undefined) {
			const references = quickerThanIds.map(lookup).filter(Boolean);
			if (!references.some((recipe) => recipe.times.some((time) => !time.approximate))) return { recipes: [] };
			const eligibleIds = filterIndexed((recipe) => matchesFilters(recipe, filters) && shorterTiming(recipe, references));
			if (!eligibleIds.length) return { recipes: [] };
			must.push({ has_id: eligibleIds });
		}
		const embeddingStartedAt = Date.now();
		const {
			vectors: [vector],
			usage,
		} = await provider.embed([query]);
		const embeddingFinishedAt = Date.now();
		const request = {
			query: vector,
			limit: Math.min(MAX_VECTOR_CANDIDATES, limit * CANDIDATE_MULTIPLIER),
		};
		if (must.length) request.filter = { must };
		const { points } = await client.query(collection, request);
		const recipes = points
			.map(({ id }) => lookup(id))
			.filter((recipe) => recipe && matchesFilters(recipe, filters))
			.slice(0, limit)
			.map(recipeSummary);
		return { recipes, embeddingUsage: usage, embeddingStartedAt, embeddingFinishedAt };
	};
}
