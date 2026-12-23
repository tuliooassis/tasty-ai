import { toRecipe } from '../src/catalog/recipes.js';

export const recipes = [
	fixture(
		1,
		'Skillet chicken',
		['1 lb chicken', '2 tbsp. olive oil', '1 lemon'],
		['Sear the chicken.', 'Simmer in lemon juice for 12 minutes.'],
	),
	fixture(
		2,
		'Slow chicken cacciatore',
		['2 lb chicken', '1 cup tomatoes'],
		['Sear the chicken.', 'Simmer the chicken and tomatoes for 40 minutes.'],
	),
	fixture(
		3,
		'Roasted salmon',
		['2 salmon fillets', '1 lemon'],
		['Total time: 15 minutes.', 'Roast for 10 minutes.'],
	),
];

function fixture(index, title, ingredients, directions) {
	return toRecipe({
		'Unnamed: 0': String(index),
		title,
		ingredients: JSON.stringify(ingredients),
		directions: JSON.stringify(directions),
		link: `https://example.test/recipe/${index}`,
		source: 'Synthetic',
		NER: '[]',
	});
}

export function mockProvider(replies) {
	return {
		async chat(name, messages) {
			const [expected, reply] = replies.shift() ?? [];
			if (expected !== name) throw new Error(`Expected ${expected}; got ${name}`);
			const input = JSON.parse(messages.at(-1).content);
			return { content: JSON.stringify(typeof reply === 'function' ? reply(input) : reply) };
		},
	};
}

export function route(action, changes = {}) {
	return {
		language: 'es',
		action,
		request: 'Cena italiana con pollo y pocos carbohidratos.',
		compareIds: [],
		chosenId: null,
		filters: { maxMinutes: null, include: [], exclude: [] },
		numericCarbs: false,
		memoryAction: 'none',
		memoryText: '',
		...changes,
	};
}
