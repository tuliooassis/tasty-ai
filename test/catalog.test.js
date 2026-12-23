import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { talkToCatalog } from '../src/mcp/catalog-client.js';
import { importCsv } from '../src/catalog/import-csv.js';
import { indexCatalog } from '../src/catalog/catalog-index.js';
import { indexedRecipeFilter, openCatalog, putRecipe, recipeLookup } from '../src/catalog/recipe-store.js';
import { comparableTimes, extractTimes, isShorterDuration, matchesFilters } from '../src/catalog/recipes.js';
import { searchCatalog } from '../src/catalog/vector-catalog.js';
import { recipes } from './fixtures.js';

const rows = [
	['', 'title', 'ingredients', 'directions', 'link', 'source', 'NER'],
	[
		'0',
		'Lemon chicken',
		'["1 lb chicken","1 lemon"]',
		JSON.stringify(['Slice the lemon.\nReserve the juice.', 'Cook Time: 20 minutes.']),
		'example.test/1',
		'Gathered',
		'["chicken"]',
	],
	[
		'1',
		'Lemon chicken',
		'["1 lb chicken","1 lemon"]',
		JSON.stringify(['Slice the lemon.\nReserve the juice.', 'Cook Time: 20 minutes.']),
		'example.test/2',
		'Recipes1M',
		'[]',
	],
	['2', 'Broken', '{"bad":true}', '["Step"]', 'example.test/3', 'Gathered', '[]'],
];
const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')).join('\n');

test('imports RecipeNLG header, deduplicates, preserves provenance and restarts cleanly', async () => {
	const db = openCatalog(':memory:');
	try {
		const rejected = [];
		assert.deepEqual(
			await importCsv(Readable.from([csv]), db, { rejected: (row) => rejected.push(row) }),
			{
				read: 3,
				imported: 1,
				duplicates: 1,
				rejected: 1,
			},
		);
		assert.deepEqual(rejected, ['2']);
		const { id } = db.prepare('SELECT id FROM recipes').get();
		const recipe = recipeLookup(db)(id);
		assert.equal(recipe.directions[0], 'Slice the lemon.\nReserve the juice.');
		assert.equal(recipe.sourceRow, 0);
		assert.equal(recipe.sourceUrl, 'https://example.test/1');
		assert.equal(recipe.times[0].minutes, 20);
		assert.deepEqual(await importCsv(Readable.from([csv]), db), {
			read: 3,
			imported: 0,
			duplicates: 2,
			rejected: 1,
		});
	} finally {
		db.close();
	}
});

test('limited import and malformed headers stop cleanly', async () => {
	const db = openCatalog(':memory:');
	try {
		let reachedEnd = false;
		function* inputChunks() {
			yield csv + '\n';
			for (let i = 0; i < 100; i++) yield 'extra,unused,row\n'.repeat(4096);
			reachedEnd = true;
		}
		const input = Readable.from(inputChunks(), { objectMode: false });
		assert.deepEqual(await importCsv(input, db, { limit: 1 }), {
			read: 1,
			imported: 1,
			duplicates: 0,
			rejected: 0,
		});
		assert.equal(reachedEnd, false);
		await assert.rejects(importCsv(Readable.from(['id,name\n1,a']), db), /header/);
	} finally {
		db.close();
	}
});

test('compares only equivalent source durations and enforces explicit total time', () => {
	assert.deepEqual(
		comparableTimes(recipes[0], recipes[1]).map(({ minutes }) => minutes),
		[12, 40],
	);
	assert.equal(comparableTimes(recipes[0], recipes[2]), null);
	assert.equal(matchesFilters(recipes[0], { maxMinutes: 15 }), false);
	assert.equal(matchesFilters(recipes[2], { maxMinutes: 15 }), true);
	assert.equal(matchesFilters(recipes[0], { include: ['chicken'], exclude: ['rice'] }), true);
	assert.equal(matchesFilters(recipes[0], { include: ['chick'] }), false);
	assert.deepEqual(extractTimes(['Total time: 1 hour 20 minutes.']), []);
	const [range] = extractTimes(['Bake for 20 to 25 minutes.']);
	assert.deepEqual(range, { kind: 'bake', minutes: 20, maxMinutes: 25, evidence: 'Bake for 20 to 25 minutes' });
	assert.equal(isShorterDuration(range, { minutes: 23 }), false);
	assert.equal(isShorterDuration(range, { minutes: 26 }), true);
	assert.equal(isShorterDuration({ minutes: 5, approximate: true }, range), false);
});

test('recovers sauté times and approximate steps from recipes already imported', () => {
	const db = openCatalog(':memory:');
	try {
		const insert = db.prepare('INSERT INTO recipes VALUES (?, ?, ?, ?, ?)');
		const [vegetables, broccoli] = [
			{
				...recipes[0],
				times: [],
				directions: ['Saute over medium heat, stirring frequently, until vegetables are tender and extra liquid has evaporated (8 to 10 minutes).'],
			},
			{
				...recipes[1],
				times: [],
				directions: ['Add the broccoli stalks and saut for 5 minutes. Cover and cook the broccoli until it is crisp-tender, about 5 more minutes.'],
			},
		];
		putRecipe(insert, vegetables);
		putRecipe(insert, broccoli);
		const lookup = recipeLookup(db);
		const former = lookup(vegetables.id);
		const latter = lookup(broccoli.id);
		const [first, second] = comparableTimes(former, latter);
		assert.equal(first.kind, 'saute');
		assert.deepEqual([first.minutes, first.maxMinutes, second.minutes], [8, 10, 5]);
		assert.equal(latter.times[1].approximate, true);
		assert.equal(isShorterDuration(second, first), true);
		assert.equal(matchesFilters(former, { maxMinutes: 15 }), false);
	} finally {
		db.close();
	}
});

test('search and lookup round-trip over MCP 2026-07-28 stdio with validation', async () => {
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [fileURLToPath(new URL('./support/catalog-server.js', import.meta.url))],
	});
	const client = await talkToCatalog(transport);
	try {
		const [summary] = await client.search({
			query: 'lemon chicken',
			filters: { maxMinutes: null, include: [], exclude: [] },
			limit: 1,
		});
		assert.equal(summary.id, recipes[0].id);
		assert.deepEqual(await client.get([summary.id]), [recipes[0]]);
		await assert.rejects(client.search({ query: '', filters: {}, limit: 0 }), /failed/);
	} finally {
		await client.close();
	}
});

test('filters the indexed recipes by comparable duration before ranking faster matches', async () => {
	const db = openCatalog(':memory:');
	try {
		const insert = db.prepare('INSERT INTO recipes VALUES (?, ?, ?, ?, ?)');
		const markIndexed = db.prepare('INSERT INTO vector_index (id, uploaded) VALUES (?, 1)');
		for (const recipe of recipes) {
			putRecipe(insert, recipe);
			markIndexed.run(recipe.id);
		}
		const [quick, slow, salmon] = recipes;
		let embeddings = 0;
		const search = searchCatalog(
			{
				async query(_, request) {
					assert.deepEqual(request.filter, { must: [{ has_id: [quick.id] }] });
					return { points: [{ id: quick.id }] };
				},
			},
			{ async embed() { embeddings++; return { vectors: [[1]] }; } },
			recipeLookup(db),
			indexedRecipeFilter(db),
		);
		const args = { query: 'Italian low-carb dinner', filters: { include: [], exclude: [], maxMinutes: null }, limit: 1 };
		const result = await search({ ...args, quickerThanIds: [slow.id] });
		assert.deepEqual(result.recipes.map(({ id }) => id), [quick.id]);
		assert.deepEqual(await search({ ...args, quickerThanIds: [salmon.id] }), { recipes: [] });
		assert.equal(embeddings, 1);
	} finally {
		db.close();
	}
});

test('indexing retries a failed upload using the stored vectors', async () => {
	const db = openCatalog(':memory:');
	try {
		const insert = db.prepare('INSERT INTO recipes VALUES (?, ?, ?, ?, ?)');
		for (const recipe of recipes) putRecipe(insert, recipe);

		let embeddingCalls = 0;
		let uploads = 0;
		const provider = {
			async embed(inputs) {
				embeddingCalls++;
				return { vectors: inputs.map(() => [1, 0]), usage: { cost: 0.01 } };
			},
		};
		const client = {
			async collectionExists() {
				return { exists: true };
			},
			async upsert(_collection, { points }) {
				uploads++;
				assert.equal(points.length, recipes.length);
				if (uploads === 1) throw new Error('Simulated Qdrant failure');
				assert.ok(points.some(({ payload }) => payload.total_minutes === 15));
			},
		};
		const settings = { db, client, provider, budget: 1, additionalCount: 0 };
		await assert.rejects(indexCatalog(settings), /Simulated Qdrant failure/);
		assert.deepEqual(await indexCatalog(settings), {
			recipes: recipes.length,
			indexed: recipes.length,
			queued: 0,
			indexingUsd: 0.01,
		});
		assert.equal(embeddingCalls, 1);
		assert.equal(uploads, 2);
	} finally {
		db.close();
	}
});
