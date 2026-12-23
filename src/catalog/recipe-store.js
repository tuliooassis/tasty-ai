import { DatabaseSync } from 'node:sqlite';
import { extractTimes, totalMinutes } from './recipes.js';

function readRecipe(record) {
	const recipe = JSON.parse(record);
	return { ...recipe, times: extractTimes(recipe.directions) };
}

export function openCatalog(path, { readOnly = false } = {}) {
	const db = new DatabaseSync(path, { readOnly });
	if (!readOnly) {
		db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, source TEXT NOT NULL,
        total_minutes INTEGER, record TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS recipes_by_source ON recipes(source, id);
      CREATE TABLE IF NOT EXISTS vector_index (
        id TEXT PRIMARY KEY, vector TEXT, uploaded INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (id) REFERENCES recipes(id)
      );
      CREATE TABLE IF NOT EXISTS indexing_requests (
        id INTEGER PRIMARY KEY, reserved_usd REAL NOT NULL, reported_usd REAL
      );
    `);
	}
	return db;
}

export function putRecipe(statement, recipe) {
	return statement.run(
		recipe.id,
		recipe.title,
		recipe.source,
		totalMinutes(recipe),
		JSON.stringify(recipe),
	);
}

export function recipeLookup(db) {
	const getOne = db.prepare('SELECT record FROM recipes WHERE id = ?');
	return (id) => {
		const row = getOne.get(id);
		return row ? readRecipe(row.record) : undefined;
	};
}

export function indexedRecipeFilter(db) {
	const indexed = db.prepare('SELECT record FROM vector_index JOIN recipes USING (id) WHERE uploaded = 1');
	return (matches) => {
		const ids = [];
		for (const { record } of indexed.iterate()) {
			const recipe = readRecipe(record);
			if (matches(recipe)) ids.push(recipe.id);
		}
		return ids;
	};
}
