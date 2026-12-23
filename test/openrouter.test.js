import assert from 'node:assert/strict';
import { test } from 'node:test';
import { models } from '../src/config.js';
import { createOpenRouter, IncompleteModelResponseError, jsonChat, objectSchema } from '../src/integrations/openrouter.js';

test('OpenRouter client handles structured chat, ordered embeddings and inline images', async () => {
	const requests = [];
	const generations = [];
	const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
	const usage = { prompt_tokens: 20, completion_tokens: 8, cost: 0.00002 };
	const vector = (first) => [first, ...Array(1535).fill(0)];
	const replies = [
		{
			id: 'chat',
			choices: [{ message: { content: '{"answer":"hola"}' }, finish_reason: 'stop' }],
			usage,
		},
		{
			id: 'embeddings',
			data: [
				{ index: 1, embedding: vector(2) },
				{ index: 0, embedding: vector(1) },
			],
		},
		{ id: 'image', data: [{ b64_json: image.toString('base64') }] },
	];
	const provider = createOpenRouter({
		apiKey: 'fixture',
		fetcher: async (url, options) => {
			requests.push({ url, headers: options.headers, payload: JSON.parse(options.body) });
			return Response.json(replies.shift());
		},
		record: (value) => generations.push(value),
	});
	assert.deepEqual(
		await jsonChat(provider, 'greeting', [{ role: 'user', content: 'Hola' }], {
			schema: objectSchema({ answer: { type: 'string' } }),
		}),
		{ answer: 'hola' },
	);
	assert.deepEqual(
		(await provider.embed(['first', 'second'])).vectors.map(([first]) => first),
		[1, 2],
	);
	assert.deepEqual(await provider.image('Plated chicken'), image);
	assert.deepEqual(
		requests.map(({ url, payload }) => [url.replace('https://openrouter.ai/api/v1/', ''), payload.model]),
		[
			['chat/completions', models.chat],
			['embeddings', models.embedding],
			['images', models.image],
		],
	);
	assert.equal(requests[0].headers.Authorization, 'Bearer fixture');
	assert.equal(requests[0].payload.response_format.type, 'json_schema');
	assert.equal(generations[0].usage.cost, usage.cost);
	assert.deepEqual(generations[0].input, [{ role: 'user', content: 'Hola' }]);
	assert.deepEqual(generations[0].output, [{ role: 'assistant', content: '{"answer":"hola"}' }]);
	assert.equal(generations[1].input, undefined);
	assert.equal(generations[1].output, undefined);
	assert.equal(generations[2].input, undefined);
	assert.equal(generations[2].output, undefined);
	assert.equal(generations[2].usage, undefined);
});

test('records the finish reason and rejects truncated structured decisions', async () => {
	const recorded = [];
	const provider = createOpenRouter({
		apiKey: 'fixture',
		fetcher: async () => Response.json({
			choices: [{ message: { content: '{"action":"search","query":"' }, finish_reason: 'length' }],
		}),
		record: (value) => recorded.push(value),
	});
	await assert.rejects(
		provider.chat('decide', [{ role: 'user', content: 'Find a quicker recipe.' }]),
		(error) => error instanceof IncompleteModelResponseError && error.finishReason === 'length',
	);
	assert.equal(recorded[0].finishReason, 'length');
});
