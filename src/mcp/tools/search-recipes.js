import { SEARCH_RECIPES_TOOL_NAME, searchRecipesInput } from '../catalog-contract.js';

export function searchRecipesTool(search) {
	return {
		name: SEARCH_RECIPES_TOOL_NAME,
		options: {
			description: 'Search RecipeNLG by semantic similarity, explicit constraints, and optional faster-than recipe IDs.',
			inputSchema: searchRecipesInput,
		},
		execute: (args) => search(args),
	};
}
