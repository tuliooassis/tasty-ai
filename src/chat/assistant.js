import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { span } from '../integrations/telemetry.js';
import { routeTurn, saveTurn } from './conversation.js';
import { decideSearch, runCatalogTool } from './recipe-search.js';
import { writeReply } from './reply.js';
import { attachDishImage, finalizeRecipe } from './final-recipe.js';

const State = Annotation.Root({
	input: Annotation(),
	session: Annotation({ default: () => null }),
	turn: Annotation(),
	output: Annotation(),
});

export function buildAssistant({ provider, catalog, makeImage, profiles, checkpointer }) {
	const graph = new StateGraph(State);
	const nodes = {
		orchestrator: (state) => routeTurn(state, provider, profiles),
		search_agent: (state) => decideSearch(state, provider),
		catalog_tool: (state) => runCatalogTool(state, catalog),
		respond: (state) => writeReply(state, provider, catalog),
		final_recipe: (state) => finalizeRecipe(state, provider, catalog),
		dish_image: (state) => attachDishImage(state, makeImage, catalog),
		save_turn: saveTurn,
	};
	for (const [name, run] of Object.entries(nodes)) {
		graph.addNode(name, (state) => span(`graph.${name}`, () => run(state)));
	}

	return graph
		.addEdge(START, 'orchestrator')
		.addConditionalEdges(
			'orchestrator',
			({ turn }) => {
				if (turn.action === 'discover') return 'search_agent';
				if (['finalize', 'retry_image'].includes(turn.action)) return 'final_recipe';
				return 'respond';
			},
			['search_agent', 'final_recipe', 'respond'],
		)
		.addConditionalEdges(
			'search_agent',
			({ turn }) => (turn.decision.action === 'finish' ? 'respond' : 'catalog_tool'),
			['respond', 'catalog_tool'],
		)
		.addEdge('catalog_tool', 'search_agent')
		.addEdge('respond', 'save_turn')
		.addEdge('final_recipe', 'dish_image')
		.addEdge('dish_image', 'save_turn')
		.addEdge('save_turn', END)
		.compile({ checkpointer });
}
