import { EMBEDDING_DIMENSIONS, models } from '../config.js';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1';
const REQUEST_TIMEOUT_MS = 35_000;
const IMAGE_TIMEOUT_MS = 65_000;
const DEFAULT_CHAT_MAX_TOKENS = 850;

export class IncompleteModelResponseError extends Error {
	constructor(operation, finishReason) {
		super(`Incomplete model response for ${operation} (${finishReason ?? 'missing choice'})`);
		this.finishReason = finishReason;
	}
}

export function createOpenRouter({
	apiKey = process.env.OPENROUTER_API_KEY,
	fetcher = fetch,
	generation,
	record,
} = {}) {
	async function call(name, path, model, payload, timeout = REQUEST_TIMEOUT_MS) {
		const run = async () => {
			if (!apiKey) throw new Error('OPENROUTER_API_KEY is required');
			const response = await fetcher(`${OPENROUTER_API_URL}/${path}`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ model, ...payload }),
				signal: AbortSignal.timeout(timeout),
			});
			if (!response.ok) {
				await response.body?.cancel();
				throw new Error(`OpenRouter ${path} returned HTTP ${response.status}`);
			}

			const result = await response.json();
			if (result.error) throw new Error(`OpenRouter ${path} returned an error`);
			const choice = result.choices?.[0];
			const message = choice?.message;
			record?.({
				model,
				usage: result.usage,
				id: result.id,
				...(payload.messages && {
					finishReason: choice?.finish_reason,
					input: payload.messages,
					output: typeof message?.content === 'string'
						? [{ role: 'assistant', content: message.content }]
						: undefined,
				}),
			});
			if (payload.messages && (!message || choice.finish_reason === 'length')) {
				throw new IncompleteModelResponseError(name, choice?.finish_reason);
			}
			return result;
		};
		return generation ? generation(name, run) : run();
	}

	return {
		async chat(
			name,
			messages,
			{ model = models.chat, schema, maxTokens = DEFAULT_CHAT_MAX_TOKENS } = {},
		) {
			const result = await call(name, 'chat/completions', model, {
				messages,
				max_tokens: maxTokens,
				provider: { require_parameters: true },
				...(model === models.judge ? { reasoning: { effort: 'minimal' } } : { temperature: 0 }),
				...(schema
					? {
							response_format: {
								type: 'json_schema',
								json_schema: { name, strict: true, schema },
							},
						}
					: {}),
			});
			return result.choices[0].message;
		},

		async embed(input) {
			const result = await call('embedding', 'embeddings', models.embedding, { input });
			const vectors = result.data?.sort((a, b) => a.index - b.index).map(({ embedding }) => embedding);
			if (
				vectors?.length !== input.length ||
				vectors.some((vector) => vector?.length !== EMBEDDING_DIMENSIONS)
			) {
				throw new Error('OpenRouter returned an invalid embedding batch');
			}
			return { vectors, usage: result.usage };
		},

		async image(prompt) {
			const result = await call('dish_image', 'images', models.image, { prompt }, IMAGE_TIMEOUT_MS);
			const encoded = result.data?.[0]?.b64_json;
			if (!encoded) throw new Error('OpenRouter returned no inline image');
			return Buffer.from(encoded, 'base64');
		},
	};
}

export function objectSchema(properties) {
	return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export async function jsonChat(provider, name, messages, options) {
	const message = await provider.chat(name, messages, options);
	try {
		return JSON.parse(message.content);
	} catch {
		throw new Error(`Invalid structured output for ${name}`);
	}
}
