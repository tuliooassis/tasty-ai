import { totalMinutes } from './recipes.js';
import {
	collection,
	embeddingText,
	initializeCollection,
	TOTAL_MINUTES_PAYLOAD_KEY,
} from './vector-catalog.js';

const SEED_LIMIT_PER_SOURCE = 1000;
const SEED_LIMIT_PER_THEME = 100;
const INDEX_BATCH_SIZE = 128;
const EMBEDDING_INPUT_OVERHEAD_BYTES = 16;
const EMBEDDING_USD_PER_MILLION_TOKENS = 0.02;
const SEED_THEMES = [
	['cacciatore', 'parmesan', 'italian chicken', 'piccata'],
	['zucchini', 'eggplant', 'caprese', 'frittata'],
	['skillet chicken', 'lemon chicken', 'garlic chicken', 'mediterranean'],
	['salmon', 'tofu', 'vegetable soup', 'bean salad'],
	['taco', 'black beans', 'stir-fry', 'shrimp'],
];

function transaction(db, write) {
	db.exec('BEGIN');
	try {
		write();
		db.exec('COMMIT');
	} catch (error) {
		db.exec('ROLLBACK');
		throw error;
	}
}

function queueRecipes(db, additionalCount) {
	const idsForSource = db.prepare('SELECT id FROM recipes WHERE source = ? ORDER BY id LIMIT ?');
	const sources = db.prepare('SELECT DISTINCT source FROM recipes ORDER BY source').all();
	const sourceIds = sources.flatMap(({ source }) => idsForSource.all(source, SEED_LIMIT_PER_SOURCE));

	const themeIds = SEED_THEMES.flatMap((terms) => {
		const titleMatches = terms.map(() => 'lower(title) LIKE ?').join(' OR ');
		return db
			.prepare(`SELECT id FROM recipes WHERE ${titleMatches} ORDER BY id LIMIT ?`)
			.all(...terms.map((term) => `%${term}%`), SEED_LIMIT_PER_THEME);
	});
	const queue = db.prepare('INSERT OR IGNORE INTO vector_index (id) VALUES (?)');
	const unqueued = db.prepare(
		'SELECT id FROM recipes WHERE id NOT IN (SELECT id FROM vector_index) ORDER BY id LIMIT ?',
	);
	transaction(db, () => {
		const seedIds = new Set([...sourceIds, ...themeIds].map(({ id }) => id));
		for (const id of seedIds) queue.run(id);
		for (const { id } of unqueued.all(additionalCount)) queue.run(id);
	});
}

function estimatedEmbeddingCost(inputs) {
	// Use bytes as a conservative token estimate before making the paid request.
	const estimatedTokens = inputs.reduce(
		(total, input) => total + Buffer.byteLength(input) + EMBEDDING_INPUT_OVERHEAD_BYTES,
		0,
	);
	return (estimatedTokens * EMBEDDING_USD_PER_MILLION_TOKENS) / 1e6;
}

export async function indexCatalog({
	db,
	client,
	provider,
	budget,
	additionalCount,
	reportProgress = () => {},
}) {
	if (!db.prepare('SELECT 1 FROM recipes LIMIT 1').get()) {
		throw new Error('Import RecipeNLG before indexing');
	}
	if (await initializeCollection(client)) db.exec('UPDATE vector_index SET uploaded = 0');
	queueRecipes(db, additionalCount);

	const spend = db.prepare(
		'SELECT coalesce(sum(coalesce(reported_usd, reserved_usd)), 0) AS total FROM indexing_requests',
	);
	const reserve = db.prepare('INSERT INTO indexing_requests (reserved_usd) VALUES (?)');
	const report = db.prepare('UPDATE indexing_requests SET reported_usd = ? WHERE id = ?');
	const save = db.prepare('UPDATE vector_index SET vector = ? WHERE id = ?');
	const markUploaded = db.prepare('UPDATE vector_index SET uploaded = 1 WHERE id = ?');
	const pending = db.prepare(`
		SELECT i.id, i.vector, r.record FROM vector_index i JOIN recipes r USING (id)
		WHERE i.uploaded = 0 ORDER BY i.id LIMIT ?
	`);

	for (let batch = pending.all(INDEX_BATCH_SIZE); batch.length; batch = pending.all(INDEX_BATCH_SIZE)) {
		const unembedded = batch.filter(({ vector }) => !vector);
		if (unembedded.length) {
			const inputs = unembedded.map(({ record }) => embeddingText(JSON.parse(record)));
			const estimatedCost = estimatedEmbeddingCost(inputs);
			if (spend.get().total + estimatedCost > budget) break;

			const reservation = reserve.run(estimatedCost).lastInsertRowid;
			const { vectors, usage } = await provider.embed(inputs);
			// Commit purchased vectors before upload so a Qdrant failure can be retried from SQLite.
			transaction(db, () => {
				for (const [index, row] of unembedded.entries()) {
					row.vector = JSON.stringify(vectors[index]);
					save.run(row.vector, row.id);
				}
				if (Number.isFinite(usage?.cost)) report.run(usage.cost, reservation);
			});
		}

		await client.upsert(collection, {
			wait: true,
			points: batch.map(({ id, vector, record }) => ({
				id,
				vector: JSON.parse(vector),
				payload: { [TOTAL_MINUTES_PAYLOAD_KEY]: totalMinutes(JSON.parse(record)) },
			})),
		});
		transaction(db, () => {
			for (const { id } of batch) markUploaded.run(id);
		});
		reportProgress({ batch: batch.length, indexingUsd: spend.get().total });
	}

	return {
		...db
			.prepare(
				`
			SELECT
				(SELECT count(*) FROM recipes) AS recipes,
				(SELECT count(*) FROM vector_index WHERE uploaded = 1) AS indexed,
				(SELECT count(*) FROM vector_index WHERE uploaded = 0) AS queued
		`,
			)
			.get(),
		indexingUsd: spend.get().total,
	};
}
