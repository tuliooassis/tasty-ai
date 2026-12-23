import { indexCatalog } from '../../src/catalog/catalog-index.js';
import { openCatalog } from '../../src/catalog/recipe-store.js';
import { qdrant } from '../../src/catalog/vector-catalog.js';
import { recipeDbPath } from '../../src/config.js';
import { createOpenRouter } from '../../src/integrations/openrouter.js';

const DEFAULT_INDEX_BUDGET_USD = 1;
const budget = Number(process.env.INDEX_BUDGET_USD ?? DEFAULT_INDEX_BUDGET_USD);
const additionalCount = Number(process.argv[2] ?? 0);

if (
	!Number.isFinite(budget) ||
	budget <= 0 ||
	!Number.isSafeInteger(additionalCount) ||
	additionalCount < 0
) {
	throw new Error('Usage: npm run index:recipes -- [additional-row-count]');
}
if (!process.env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is required');

const db = openCatalog(recipeDbPath);
try {
	const summary = await indexCatalog({
		db,
		client: qdrant(),
		provider: createOpenRouter(),
		budget,
		additionalCount,
		reportProgress: (progress) => console.log(JSON.stringify(progress)),
	});
	console.log(JSON.stringify(summary));
} finally {
	db.close();
}
