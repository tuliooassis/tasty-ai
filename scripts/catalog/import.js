import { createReadStream } from 'node:fs';
import { prepareDataDir, recipeDbPath } from '../../src/config.js';
import { openCatalog } from '../../src/catalog/recipe-store.js';
import { datasetRevision } from '../../src/catalog/recipes.js';
import { importCsv } from '../../src/catalog/import-csv.js';

const DEFAULT_ROW_LIMIT = 100_000;
const MAX_REJECTED_ROW_SAMPLES = 20;

const [input, limitArg] = process.argv.slice(2);
const limit = limitArg === undefined ? DEFAULT_ROW_LIMIT : Number(limitArg);
if (!input || !Number.isSafeInteger(limit) || limit < 1) {
	throw new Error('Usage: npm run import -- <RecipeNLG.csv> [row-limit]');
}
prepareDataDir();
const db = openCatalog(recipeDbPath);
const rejectedRows = [];
try {
	const stats = await importCsv(createReadStream(input), db, {
		limit,
		rejected(row) {
			if (rejectedRows.length < MAX_REJECTED_ROW_SAMPLES) rejectedRows.push(row);
		},
	});
	console.log(JSON.stringify({ datasetRevision, ...stats, rejectedRowSample: rejectedRows }, null, 2));
} finally {
	db.close();
}
