import { createHash } from 'node:crypto';
import { z } from 'zod';

export const datasetRevision = '38412addeaba309879c96f3129c47cb2f3d53791';

const textArray = z.array(z.string());
const timePattern =
	/\b(total|prep(?:aration)?|cook(?:ing)?)\s+time\s*[:=]?\s*(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/gi;
const stepPattern =
	/\b(?<verb>bake|simmer|roast|grill|boil|chill|marinate|saut(?:é|e)?|cook)(?![\p{L}])[^.!?;]{0,180}?(?:\bfor\s+|\(\s*|(?=\b(?:about|approximately)\s+))(?:(?<approximate>about|approximately)\s+)?(?<start>\d{1,3})(?:\s*(?:to\b|[-–])\s*(?<end>\d{1,3}))?(?:\s+more)?\s*(?<unit>minutes?|mins?|hours?|hrs?)\b(?!\s*(?:to\b|[-–]|(?:and\s+)?\d))\)?/giu;

export function extractTimes(directions) {
	const times = [];
	const add = (kind, match, step) => {
		const [, , amount, unit] = match;
		const followingText = step.slice(match.index + match[0].length);
		const previousText = step.slice(Math.max(0, match.index - 15), match.index);
		if (
			/^\s*(?:to\b|[-–]|(?:and\s+)?\d)/iu.test(followingText) ||
			/(?:about|approximately|at least|up to)\s*$/iu.test(previousText)
		)
			return;
		const minutes = Number(amount) * (/^h/i.test(unit) ? 60 : 1);
		if (minutes > 0) times.push({ kind, minutes, evidence: match[0] });
	};

	for (const step of directions) {
		for (const match of step.matchAll(timePattern)) {
			const kind = match[1].toLowerCase();
			add(kind === 'total' ? kind : kind.slice(0, 4), match, step);
		}
		for (const match of step.matchAll(stepPattern)) {
			const { verb, start, end, unit, approximate } = match.groups;
			const action = verb.toLowerCase();
			const kind = action.startsWith('saut') ? 'saute' : action === 'cook' ? 'cook_step' : action;
			const multiplier = /^h/i.test(unit) ? 60 : 1;
			const minutes = Number(start) * multiplier;
			const maxMinutes = Number(end ?? start) * multiplier;
			if (minutes <= 0 || maxMinutes < minutes) continue;
			times.push({
				kind,
				minutes,
				...(end && { maxMinutes }),
				...(approximate && { approximate: true }),
				evidence: match[0],
			});
		}
	}
	return times;
}

export function comparableTimes(first, second) {
	for (const kind of [
		'total',
		'prep',
		'cook',
		'bake',
		'simmer',
		'roast',
		'grill',
		'boil',
		'saute',
		'chill',
		'marinate',
		'cook_step',
	]) {
		const firstTime = singleDuration(first, kind);
		const secondTime = singleDuration(second, kind);
		if (firstTime && secondTime) return [firstTime, secondTime];
	}
	return null;
}

export function isShorterDuration(first, second) {
	return !first.approximate && !second.approximate && (first.maxMinutes ?? first.minutes) < second.minutes;
}

export function shorterTiming(recipe, references) {
	if (references.some(({ id }) => id === recipe.id)) return null;
	for (const reference of references) {
		const times = comparableTimes(recipe, reference);
		if (times && isShorterDuration(...times)) {
			return { referenceTitle: reference.title, recipeTime: times[0], referenceTime: times[1] };
		}
	}
	return null;
}

function normalize(text) {
	return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function sha256(text) {
	return createHash('sha256').update(text).digest('hex');
}

function pointId(hex) {
	return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join(
		'-',
	);
}

export function toRecipe(row) {
	const title = row.title.trim();
	const readList = (value) =>
		textArray
			.parse(JSON.parse(value))
			.map((text) => text.trim())
			.filter(Boolean);
	const ingredients = readList(row.ingredients);
	const directions = readList(row.directions);
	const entities = readList(row.NER);
	if (!title || !ingredients.length || !directions.length)
		throw new Error('Missing title, ingredients or directions');
	const digest = sha256(
		JSON.stringify([normalize(title), ingredients.map(normalize), directions.map(normalize)]),
	);
	let sourceUrl = null;
	if (row.link.trim()) {
		const candidate = /^\w+:/.test(row.link) ? row.link : `https://${row.link}`;
		const url = URL.parse(candidate);
		if (url && ['http:', 'https:'].includes(url.protocol)) sourceUrl = url.href;
	}
	return {
		id: pointId(digest),
		title,
		ingredients,
		directions,
		entities,
		sourceUrl,
		source: row.source,
		sourceRow: Number(row['Unnamed: 0']),
		times: extractTimes(directions),
	};
}

function singleDuration(recipe, kind) {
	const matches = recipe.times.filter((duration) => duration.kind === kind);
	return matches.length === 1 ? matches[0] : null;
}

export function totalMinutes(recipe) {
	return singleDuration(recipe, 'total')?.minutes ?? null;
}

export function recipeSummary(recipe) {
	return {
		id: recipe.id,
		title: recipe.title,
		ingredients: recipe.ingredients,
		times: recipe.times,
		totalMinutes: totalMinutes(recipe),
		sourceUrl: recipe.sourceUrl,
	};
}

export function matchesFilters(recipe, filters) {
	const total = totalMinutes(recipe);
	if (filters.maxMinutes != null && (total === null || total > filters.maxMinutes)) return false;

	const recipeWords = wordsIn(recipe.ingredients.join(' '));
	const ingredientText = ` ${recipeWords.join(' ')} `;
	const mentions = (phrase) => {
		const words = wordsIn(phrase);
		return words.length > 0 && ingredientText.includes(` ${words.join(' ')} `);
	};
	return (filters.include ?? []).every(mentions) && !(filters.exclude ?? []).some(mentions);
}

function wordsIn(text) {
	return normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}
