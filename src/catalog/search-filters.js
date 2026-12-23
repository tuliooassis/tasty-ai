import { z } from 'zod';

export const MAX_SEARCH_QUERY_LENGTH = 500;
export const MAX_RECIPE_LOOKUP_IDS = 12;

const MAX_INGREDIENT_FILTERS = 6;
const MAX_INGREDIENT_FILTER_LENGTH = 60;

export const filtersSchema = z.object({
	maxMinutes: z.number().int().positive().nullable(),
	include: z.array(z.string().min(1).max(MAX_INGREDIENT_FILTER_LENGTH)).max(MAX_INGREDIENT_FILTERS),
	exclude: z.array(z.string().min(1).max(MAX_INGREDIENT_FILTER_LENGTH)).max(MAX_INGREDIENT_FILTERS),
});
