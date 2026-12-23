import { recipeSummary } from '../catalog/recipes.js';
import { IncompleteModelResponseError } from '../integrations/openrouter.js';
import { askCookingModel } from './cooking-model.js';

const MAX_DISCOVERY_TOOL_CALLS = 3;
const MAX_SEARCH_RESULTS_PER_CALL = 8;
const MAX_INGREDIENTS_PER_EVIDENCE_RECIPE = 30;

export async function decideSearch({ turn }, provider) {
	const input = {
		request: turn.request,
		optionLimit: turn.optionLimit,
		findQuicker: turn.findQuicker,
		remembered: turn.remembered,
		filters: turn.filters,
		previous: turn.previous.shortlist,
		evidence: turn.evidence,
		callsRemaining: MAX_DISCOVERY_TOOL_CALLS - turn.toolCalls,
	};
	const decision = await askCookingModel(provider, 'decide', input).catch((error) => {
		if (!(error instanceof IncompleteModelResponseError) || error.finishReason !== 'length') throw error;
		return askCookingModel(provider, 'decide', { ...input, compactRetry: true });
	});
	const seen = new Set(turn.candidates.map(({ id }) => id));
	if (decision.action === 'lookup' || decision.action === 'finish') {
		decision.ids = [...new Set(decision.ids)].filter((id) => seen.has(id));
	}
	const invalid =
		(decision.action === 'search' && !decision.query.trim()) ||
		(decision.action === 'lookup' && !decision.ids.length);
	if (turn.toolCalls === MAX_DISCOVERY_TOOL_CALLS || invalid) {
		return {
			turn: {
				...turn,
				decision: { action: 'finish', ids: decision.action === 'finish' ? decision.ids : [] },
			},
		};
	}
	return { turn: { ...turn, decision } };
}

export async function runCatalogTool({ turn }, catalog) {
	const { decision } = turn;
	const results =
		decision.action === 'search'
			? await catalog.search({
					query: decision.query,
					filters: turn.filters,
					limit: MAX_SEARCH_RESULTS_PER_CALL,
					...(turn.findQuicker && { quickerThanIds: turn.previous.shortlist.map(({ id }) => id) }),
				})
			: await catalog.get(decision.ids);
	const candidates = new Map(turn.candidates.map((recipe) => [recipe.id, recipe]));
	for (const recipe of results) candidates.set(recipe.id, recipe);
	const evidence = results.map((recipe) => {
		const summary = recipe.directions ? recipeSummary(recipe) : recipe;
		return {
			...summary,
			ingredients: summary.ingredients.slice(0, MAX_INGREDIENTS_PER_EVIDENCE_RECIPE),
		};
	});
	return {
		turn: {
			...turn,
			candidates: [...candidates.values()],
			toolCalls: turn.toolCalls + 1,
			evidence: [
				...turn.evidence,
				{
					action: decision.action,
					query: decision.query,
					results: evidence,
				},
			],
		},
	};
}
