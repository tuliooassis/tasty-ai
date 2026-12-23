import { z } from 'zod';
import { filtersSchema, MAX_RECIPE_LOOKUP_IDS, MAX_SEARCH_QUERY_LENGTH } from '../catalog/search-filters.js';

const MAX_SEARCH_RESULTS = 12;

export const SEARCH_RECIPES_TOOL_NAME = 'search_recipes';
export const GET_RECIPES_TOOL_NAME = 'get_recipes';

export const searchRecipesInput = z.object({
	query: z.string().trim().min(1).max(MAX_SEARCH_QUERY_LENGTH),
	filters: filtersSchema,
	limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS),
	quickerThanIds: z.array(z.guid()).max(MAX_RECIPE_LOOKUP_IDS).optional(),
});

export const getRecipesInput = z.object({
	ids: z.array(z.guid()).min(1).max(MAX_RECIPE_LOOKUP_IDS),
});
