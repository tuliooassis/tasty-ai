import { comparableTimes, isShorterDuration, matchesFilters, recipeSummary, shorterTiming } from '../catalog/recipes.js';
import { askCookingModel, MAX_SHORTLIST_RECIPES } from './cooking-model.js';

const MAX_COMPARISON_RECIPES = 2;

export async function writeReply({ input, turn }, provider, catalog) {
	let options = [];
	let comparisons = null;
	if (turn.action === 'discover') {
		const seenTitles = new Set();
		options = turn.decision.ids
			.map((id) => turn.candidates.find((recipe) => recipe.id === id))
			.filter(Boolean)
			.filter((recipe) => matchesFilters(recipe, turn.filters))
			.filter((recipe) => !turn.findQuicker || shorterTiming(recipe, turn.previous.shortlist))
			.filter(({ title }) => {
				const key = title.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
				if (seenTitles.has(key)) return false;
				seenTitles.add(key);
				return true;
			})
			.slice(0, turn.optionLimit ?? MAX_SHORTLIST_RECIPES)
			.map(recipeSummary);
	}
	if (turn.action === 'compare') {
		const rememberedPair = turn.previous.comparisonIds;
		const requested = turn.compareIds.length
			? turn.compareIds
			: rememberedPair?.length
				? rememberedPair
				: turn.previous.shortlist.map(({ id }) => id);
		const records = requested.length ? await catalog.get(requested.slice(0, MAX_COMPARISON_RECIPES)) : [];
		const [first, second] = records;
		const sameKindTimes = first && second ? comparableTimes(first, second) : null;
		const shorterRecipeId = sameKindTimes
			? [first, second].find((_, index) => isShorterDuration(sameKindTimes[index], sameKindTimes[1 - index]))?.id
			: null;
		comparisons = {
			records: records.map(recipeSummary),
			sameKindTimes,
			shorterRecipeId: shorterRecipeId ?? null,
		};
	}
	const { reply, titles, reasons } = await askCookingModel(provider, 'wording', {
		language: turn.language ?? 'the language of the user message',
		userMessage: input.message,
		action: turn.action,
		greeting: turn.greeting,
		request: turn.request,
		options: turn.findQuicker
			? options.map((option) => ({ ...option, timingComparison: shorterTiming(option, turn.previous.shortlist) }))
			: options,
		comparisons,
		findQuicker: turn.findQuicker,
		numericCarbs: turn.numericCarbs,
		memoryAction: turn.memoryAction,
	});
	return {
		turn: {
			...turn,
			comparisons,
			reply,
			options: options.map((recipe, index) => ({
				...recipe,
				title: titles[index] || recipe.title,
				reason: reasons[index] || '',
			})),
		},
	};
}
