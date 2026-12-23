import { askCookingModel } from './cooking-model.js';

const MAX_RECENT_EXCHANGES = 6;
const MAX_RECENT_RECIPES = 12;
const emptyFilters = { maxMinutes: null, include: [], exclude: [] };
const cuisineLabels = new Set([
	'italian', 'brazilian', 'mexican', 'american', 'chinese', 'japanese', 'korean', 'indian', 'thai',
	'french', 'greek', 'spanish', 'mediterranean', 'vietnamese',
]);
const standaloneGreeting =
	/^(?:hi|hello|hey|oi|olá|ola|hola|good morning|good afternoon|good evening|bom dia|boa tarde|boa noite|buenos días|buenas tardes|buenas noches)$/iu;

export async function routeTurn({ input, session }, provider, profiles) {
	const { profileId, message } = input;
	const profile = profiles.get(profileId);
	const previous = session ?? {
		language: null,
		request: '',
		filters: emptyFilters,
		history: [],
		shortlist: [],
		selected: null,
	};
	const greeting = standaloneGreeting.test(message.replace(/^[\s¡¿]+|[\s!?.…]+$/gu, ''));
	const proposal = await askCookingModel(provider, 'route', { message, profile, previous });
	const plan = greeting
		? {
				...proposal,
				action: 'clarify',
				request: previous.request,
				filters: previous.filters,
				numericCarbs: false,
				memoryAction: 'none',
			}
		: proposal;
	const language = previous.language ?? plan.language;
	let remembered = profile;
	if (plan.memoryAction !== 'none') {
		remembered = plan.memoryAction === 'remember' ? plan.memoryText : '';
		profiles.set(profileId, remembered);
	}
	const shortlistIds = previous.shortlist.map(({ id }) => id);
	const knownIds = new Set([...shortlistIds, ...(previous.recentRecipes ?? []).map(({ id }) => id)]);
	const compareIds = [...new Set(plan.compareIds)].filter((id) => knownIds.has(id));
	const chosenId = shortlistIds.includes(plan.chosenId) ? plan.chosenId : null;
	let action = plan.action;
	if ((action === 'finalize' && !chosenId) || (action === 'retry_image' && !previous.selected))
		action = 'clarify';
	const filters = {
		...plan.filters,
		include: plan.filters.include.filter((term) => !cuisineLabels.has(term.trim().toLowerCase())),
		exclude: plan.filters.exclude.filter((term) => !cuisineLabels.has(term.trim().toLowerCase())),
	};
	return {
		turn: {
			...plan,
			filters,
			greeting,
			previous,
			language,
			remembered,
			compareIds,
			chosenId,
			action,
			candidates: [],
			evidence: [],
			toolCalls: 0,
		},
	};
}

export function saveTurn({ input, turn }) {
	const newShortlist = turn.action === 'discover' && turn.options.length > 0;
	const shortlist = newShortlist ? turn.options : turn.previous.shortlist;
	const recentRecipes = new Map();
	for (const { id, title } of [...shortlist, ...turn.previous.shortlist, ...(turn.previous.recentRecipes ?? [])]) {
		if (!recentRecipes.has(id)) recentRecipes.set(id, { id, title });
	}
	const comparisonIds = newShortlist
		? []
		: (turn.comparisons?.records.map(({ id }) => id) ?? turn.previous.comparisonIds ?? []);
	const searchQueries = turn.evidence.filter(({ action }) => action === 'search').map(({ query }) => query);
	const output = {
		language: turn.language,
		reply: turn.reply ?? '',
		options: turn.options ?? [],
		recipe: turn.finalRecipe ?? null,
		action: turn.action,
		toolCalls: turn.toolCalls,
		revisedSearch: new Set(searchQueries).size > 1,
	};
	return {
		output,
		session: {
			language: turn.greeting ? turn.previous.language : turn.language,
			request: turn.request,
			filters: turn.filters,
			shortlist,
			recentRecipes: [...recentRecipes.values()].slice(0, MAX_RECENT_RECIPES),
			comparisonIds,
			selected: turn.finalRecipe ?? turn.previous.selected,
			history: [...turn.previous.history, { user: input.message, assistant: output.reply }].slice(
				-MAX_RECENT_EXCHANGES,
			),
		},
		turn: null,
	};
}
