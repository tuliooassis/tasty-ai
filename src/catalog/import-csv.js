import { parse } from 'csv-parse';
import { pipeline } from 'node:stream/promises';
import { putRecipe } from './recipe-store.js';
import { toRecipe } from './recipes.js';

const IMPORT_BATCH_SIZE = 1000;
const MAX_CSV_RECORD_SIZE = 512_000;

const columns = ['Unnamed: 0', 'title', 'ingredients', 'directions', 'link', 'source', 'NER'];

export async function importCsv(input, db, { limit = Infinity, rejected = () => {} } = {}) {
	const stats = { imported: 0, duplicates: 0, rejected: 0, read: 0 };
	const stopImport = new AbortController();
	const insert = db.prepare('INSERT OR IGNORE INTO recipes VALUES (?, ?, ?, ?, ?)');
	const parser = parse({
		bom: true,
		columns(header) {
			if (header[0] === '') header[0] = 'Unnamed: 0';
			if (!columns.every((column) => header.includes(column)))
				throw new Error('RecipeNLG CSV header does not match');
			return header;
		},
		skip_empty_lines: true,
		max_record_size: MAX_CSV_RECORD_SIZE,
		relax_column_count: true,
	});

	const writeRows = async (rows) => {
		db.exec('BEGIN');
		try {
			for await (const row of rows.iterator({ destroyOnReturn: false })) {
				stats.read++;
				let recipe;
				try {
					recipe = toRecipe(row);
				} catch {
					stats.rejected++;
					rejected(row['Unnamed: 0'] ?? stats.read);
				}
				if (recipe) {
					const result = putRecipe(insert, recipe);
					stats[result.changes ? 'imported' : 'duplicates']++;
				}
				if (stats.read % IMPORT_BATCH_SIZE === 0) db.exec('COMMIT; BEGIN');
				if (stats.read >= limit) break;
			}
			db.exec('COMMIT');
		} catch (error) {
			db.exec('ROLLBACK');
			throw error;
		}
		if (stats.read >= limit) stopImport.abort();
	};

	try {
		await pipeline(input, parser, writeRows, { signal: stopImport.signal });
	} catch (error) {
		if (!stopImport.signal.aborted || error.code !== 'ABORT_ERR') throw error;
	}
	return stats;
}
