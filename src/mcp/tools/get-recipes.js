import { GET_RECIPES_TOOL_NAME, getRecipesInput } from '../catalog-contract.js';

export function getRecipesTool(lookup) {
	return {
		name: GET_RECIPES_TOOL_NAME,
		options: {
			description: 'Look up RecipeNLG recipes by ID in the requested order.',
			inputSchema: getRecipesInput,
		},
		execute: ({ ids }) => ({ recipes: ids.map(lookup).filter(Boolean) }),
	};
}
