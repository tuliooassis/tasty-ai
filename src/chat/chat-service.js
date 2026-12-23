import { SqliteSaver } from '@langchain/langgraph-checkpoint-sqlite';
import { buildAssistant } from './assistant.js';
import { turnTrace } from '../integrations/telemetry.js';

const GRAPH_RECURSION_LIMIT = 24;

export function createChatService({ provider, catalog, makeImage, profiles, checkpointPath }) {
	const checkpointer = SqliteSaver.fromConnString(checkpointPath);
	const graph = buildAssistant({ provider, catalog, makeImage, profiles, checkpointer });
	const active = new Set();
	return {
		async chat({ profileId, threadId, message, traceId }) {
			if (active.has(threadId)) {
				throw Object.assign(new Error('This conversation is already processing a message'), {
					status: 409,
				});
			}
			active.add(threadId);
			try {
				return await turnTrace(threadId, async (observation) => {
					observation.update({ input: message });
					const { output } = await graph.invoke(
						{ input: { profileId, message } },
						{
							configurable: { thread_id: threadId },
							recursionLimit: GRAPH_RECURSION_LIMIT,
						},
					);
					observation.update({
						output: output.reply,
						metadata: {
							threadId,
							action: output.action,
							specialistToolCalls: output.toolCalls,
							revisedSearch: output.revisedSearch,
						},
					});
					traceId?.(observation.traceId);
					return { threadId, ...output };
				});
			} finally {
				active.delete(threadId);
			}
		},
		close: () => checkpointer.db.close(),
	};
}
