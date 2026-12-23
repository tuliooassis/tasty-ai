import { recipeSummary } from '../catalog/recipes.js';
import { span } from '../integrations/telemetry.js';
import { askCookingModel } from './cooking-model.js';

const QUANTITY_PATTERN =
	/[+-]?\d+(?:[.,]\d+)?(?:\/\d+)?(?:\s*(?:°\s*[CF]?|tsp\.?|tbsp\.?|cups?|ounces?|oz\.?|lbs?\.?|kg\b|g\b|ml\b|liters?|minutes?|mins?\.?|hours?|hrs?\.?|c\.(?=\s)|T\.(?=\s)))?|[¼½¾⅓⅔⅛⅜⅝⅞]/gi;
const PLACEHOLDER_PATTERN = /⟦\d+⟧/g;
const NUMBER_PATTERN = /\d|[¼½¾⅓⅔⅛⅜⅝⅞]/u;

function protectQuantities(items) {
	let nextPlaceholder = 0;
	const lines = items.map((original) => {
		const quantities = new Map();
		const masked = original.replace(QUANTITY_PATTERN, (quantity) => {
			const placeholder = `⟦${nextPlaceholder++}⟧`;
			quantities.set(placeholder, quantity);
			return placeholder;
		});
		return { original, masked, quantities };
	});

	return {
		masked: lines.map(({ masked }) => masked),
		restore(translated) {
			if (translated?.length !== lines.length) return items;
			return lines.map(({ original, quantities }, index) => {
				const text = translated[index];
				if (typeof text !== 'string' || !text.trim()) return original;
				const expected = [...quantities.keys()];
				const actual = text.match(PLACEHOLDER_PATTERN) ?? [];
				if (expected.join() !== actual.join()) return original;
				if (NUMBER_PATTERN.test(text.replace(PLACEHOLDER_PATTERN, ''))) return original;
				return text.replace(PLACEHOLDER_PATTERN, (placeholder) => quantities.get(placeholder));
			});
		},
	};
}

async function loadSelectedRecipe(catalog, id) {
	const [recipe] = await catalog.get([id]);
	if (!recipe) throw new Error('Selected recipe could not be loaded');
	return recipe;
}

export async function finalizeRecipe({ turn }, provider, catalog) {
	if (turn.action === 'retry_image') {
		return { turn: { ...turn, finalRecipe: turn.previous.selected } };
	}
	const recipe = await loadSelectedRecipe(catalog, turn.chosenId);
	const ingredients = protectQuantities(recipe.ingredients);
	const directions = protectQuantities(recipe.directions);
	const localized = await askCookingModel(provider, 'final', {
		language: turn.language,
		title: recipe.title,
		ingredients: ingredients.masked,
		directions: directions.masked,
	});
	return {
		turn: {
			...turn,
			sourceRecipe: recipe,
			reply: localized.reply,
			finalRecipe: {
				...recipeSummary(recipe),
				title: localized.title,
				ingredients: ingredients.restore(localized.ingredients),
				directions: directions.restore(localized.directions),
				imageNotice: localized.imageNotice,
			},
		},
	};
}

export async function attachDishImage({ turn }, makeImage, catalog) {
	const recipe = turn.sourceRecipe ?? (await loadSelectedRecipe(catalog, turn.finalRecipe.id));
	let imageUrl;
	try {
		imageUrl = await makeImage(recipe);
	} catch (error) {
		await span('image.unavailable', (observation) => {
			observation.update({ level: 'ERROR', statusMessage: error.message });
		});
	}
	return {
		turn: {
			...turn,
			reply: turn.reply ?? (imageUrl ? '' : turn.finalRecipe.imageNotice),
			finalRecipe: { ...turn.finalRecipe, imageUrl: imageUrl ?? null },
		},
	};
}
