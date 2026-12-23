import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createChatService } from '../src/chat/chat-service.js';
import { imageService } from '../src/integrations/images.js';
import { IncompleteModelResponseError } from '../src/integrations/openrouter.js';
import { recipeSummary } from '../src/catalog/recipes.js';
import { openProfiles } from '../src/chat/sessions.js';
import { mockProvider, recipes, route } from './fixtures.js';

const [quick, slow, salmon] = recipes;
const wording = {
	reply: 'Estas son dos opciones.',
	titles: ['Pollo al limón', 'Pollo cacciatore'],
	reasons: ['Con limón.', 'Con tomate.'],
};

test('a standalone greeting skips recipe search and leaves the first meal request to set the language', async () => {
	const profiles = openProfiles(':memory:');
	const profileId = randomUUID();
	profiles.set(profileId, 'Prefers chicken');
	const threadId = profiles.createThread(profileId);
	const provider = mockProvider([
		['route', route('discover', { language: 'en' })],
		['wording', ({ greeting, language }) => {
			assert.equal(greeting, true);
			assert.equal(language, 'en');
			return { reply: 'Hi! What would you like to cook?', titles: [], reasons: [] };
		}],
		['route', ({ previous }) => {
			assert.equal(previous.language, null);
			assert.equal(previous.request, '');
			return route('discover', { language: 'pt-BR' });
		}],
		['decide', { action: 'finish', query: '', ids: [] }],
		['wording', { reply: 'Não encontrei opções.', titles: [], reasons: [] }],
	]);
	const service = createChatService({ provider, profiles, catalog: {}, checkpointPath: ':memory:' });
	try {
		const greeting = await service.chat({ profileId, threadId, message: 'Hi!' });
		assert.equal(greeting.action, 'clarify');
		assert.equal(greeting.toolCalls, 0);
		assert.deepEqual(greeting.options, []);
		const next = await service.chat({ profileId, threadId, message: 'Oi, quero jantar italiano.' });
		assert.equal(next.action, 'discover');
		assert.equal(next.language, 'pt-BR');
	} finally {
		service.close();
		profiles.close();
	}
});

test('Spanish conversation iterates, survives restart, compares source times and finalizes', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'tasty-chat-'));
	const path = join(directory, 'checkpoints.sqlite');
	const profiles = openProfiles(join(directory, 'profiles.sqlite'));
	const replies = [
		['route', route('discover', { memoryAction: 'remember', memoryText: 'Prefiere pollo' })],
		['decide', { action: 'search', query: 'italian dinner', ids: [] }],
		[
			'decide',
			({ evidence }) => {
				assert.equal(evidence[0].results.length, 0);
				return { action: 'search', query: 'italian chicken lemon', ids: [] };
			},
		],
		['decide', { action: 'finish', query: '', ids: [quick.id, slow.id] }],
		['wording', wording],
		[
			'route',
			({ previous, profile }) => {
				assert.equal(previous.language, 'es');
				assert.equal(previous.shortlist[0].id, quick.id);
				assert.equal(profile, 'Prefiere pollo');
				return route('compare', { language: 'en', compareIds: [quick.id, slow.id] });
			},
		],
		[
			'wording',
			({ language, comparisons }) => {
				assert.equal(language, 'es');
				assert.deepEqual(
					comparisons.sameKindTimes.map(({ minutes }) => minutes),
					[12, 40],
				);
				return {
					reply: 'La primera se cocina a fuego lento durante 12 minutos y la segunda durante 40.',
					titles: [],
					reasons: [],
				};
			},
		],
		['route', route('finalize', { chosenId: quick.id })],
		[
			'final',
			({ ingredients, directions }) => ({
				reply: 'Aquí tienes la receta.',
				title: 'Pollo al limón',
				ingredients: [ingredients[0].replace('chicken', 'pollo'), 'aceite de oliva', ingredients[2]],
				directions: directions.map((item) => item.replace('the chicken', 'el pollo')),
				imageNotice: 'La imagen no está disponible.',
			}),
		],
		['route', route('retry_image')],
		['route', route('clarify', { memoryAction: 'forget' })],
		['wording', { reply: 'He olvidado tu preferencia.', titles: [], reasons: [] }],
	];
	const provider = mockProvider(replies);
	const lookups = [];
	const catalog = {
		search: async ({ query }) => (query === 'italian dinner' ? [] : [quick, slow].map(recipeSummary)),
		get: async (ids) => {
			lookups.push(ids);
			return ids.map((id) => recipes.find((recipe) => recipe.id === id)).filter(Boolean);
		},
	};
	let images = 0;
	const options = {
		provider,
		catalog,
		profiles,
		checkpointPath: path,
		makeImage: async ({ id }) => {
			assert.equal(id, quick.id);
			images++;
			if (images === 1) throw new Error('test image timeout');
			return '/images/demo.png';
		},
	};
	let service = createChatService(options);
	const profileId = randomUUID();
	const threadId = profiles.createThread(profileId);
	const chat = (message) => service.chat({ profileId, threadId, message });

	try {
		const first = await chat('Prefiero pollo. Recuérdalo y sugiere una cena italiana.');
		assert.equal(first.toolCalls, 2);
		assert.equal(first.revisedSearch, true);
		assert.equal(first.options.length, 2);
		service.close();
		service = createChatService(options);
		const compared = await chat('¿Cuál se cocina más rápido?');
		assert.equal(compared.language, 'es');
		assert.match(compared.reply, /12.*40/);
		const final = await chat('Elijo la primera.');
		assert.equal(final.recipe.id, quick.id);
		assert.equal(final.recipe.imageUrl, null);
		assert.equal(final.recipe.ingredients[0], '1 lb pollo');
		assert.equal(final.recipe.ingredients[1], quick.ingredients[1]);
		assert.deepEqual(lookups, [[quick.id, slow.id], [quick.id]]);
		assert.equal((await chat('Vuelve a generar la imagen.')).recipe.imageUrl, '/images/demo.png');
		assert.deepEqual(lookups, [[quick.id, slow.id], [quick.id], [quick.id]]);
		await chat('Olvida mi preferencia.');
		assert.equal(profiles.get(profileId), '');
		assert.equal(profiles.ownsThread(randomUUID(), threadId), false);
		assert.equal(replies.length, 0);
	} finally {
		service.close();
		profiles.close();
		await rm(directory, { recursive: true, force: true });
	}
});

test('caps discovery calls and rejects candidates that violate a hard total limit', async () => {
	const profiles = openProfiles(':memory:');
	const filter = { maxMinutes: 15, include: [], exclude: [] };
	const decisions = ['first', 'second', 'third'].map((query) => [
		'decide',
		{ action: 'search', query, ids: [] },
	]);
	const provider = mockProvider([
		['route', route('discover', { filters: filter })],
		...decisions,
		['decide', { action: 'finish', query: '', ids: [quick.id, salmon.id] }],
		[
			'wording',
			{ reply: 'Encontré una receta.', titles: ['Salmón'], reasons: ['Quince minutos en total.'] },
		],
	]);
	const service = createChatService({
		provider,
		profiles,
		checkpointPath: ':memory:',
		makeImage() {},
		catalog: { search: async () => [quick, salmon].map(recipeSummary) },
	});
	try {
		const profileId = randomUUID();
		const output = await service.chat({
			profileId,
			threadId: profiles.createThread(profileId),
			message: 'Máximo quince minutos',
		});
		assert.equal(output.toolCalls, 3);
		assert.deepEqual(
			output.options.map(({ id }) => id),
			[salmon.id],
		);
	} finally {
		service.close();
		profiles.close();
	}
});

test('honors a requested option count and skips duplicate catalog titles', async () => {
	const profiles = openProfiles(':memory:');
	const duplicate = { ...recipeSummary(slow), id: randomUUID(), title: `  ${slow.title.toUpperCase()}  ` };
	const results = [recipeSummary(slow), duplicate, recipeSummary(quick), recipeSummary(salmon)];
	const service = createChatService({
		provider: mockProvider([
			['route', route('discover', { language: 'pt-BR', optionLimit: 2 })],
			['decide', { action: 'search', query: 'italian chicken', ids: [] }],
			['decide', { action: 'finish', query: '', ids: results.map(({ id }) => id) }],
			['wording', ({ options }) => {
				assert.deepEqual(options.map(({ id }) => id), [slow.id, quick.id]);
				return wording;
			}],
		]),
		profiles,
		checkpointPath: ':memory:',
		makeImage() {},
		catalog: { search: async () => results },
	});
	try {
		const profileId = randomUUID();
		const result = await service.chat({
			profileId,
			threadId: profiles.createThread(profileId),
			message: 'Me dê duas opções de jantar italiano.',
		});
		assert.deepEqual(result.options.map(({ id }) => id), [slow.id, quick.id]);
	} finally {
		service.close();
		profiles.close();
	}
});

test('recommends faster recipes only when comparable durations support them', async () => {
	const profiles = openProfiles(':memory:');
	const untimed = { ...recipeSummary(salmon), title: 'Quick Italian dinner', times: [], totalMinutes: null };
	const service = createChatService({
		provider: mockProvider([
			['route', route('discover')],
			['decide', { action: 'search', query: 'italian dinner', ids: [] }],
			['decide', { action: 'finish', query: '', ids: [slow.id] }],
			['wording', wording],
			['route', route('discover', { findQuicker: true, filters: { maxMinutes: null, include: ['Italian', 'chicken'], exclude: [] } })],
			['decide', { action: 'search', query: 'quicker italian dinner', ids: [] }],
			['decide', () => { throw new IncompleteModelResponseError('decide', 'length'); }],
			['decide', ({ compactRetry, callsRemaining, evidence }) => {
				assert.equal(compactRetry, true);
				assert.equal(callsRemaining, 2);
				assert.equal(evidence.length, 1);
				return { action: 'finish', query: '', ids: [untimed.id, quick.id, slow.id] };
			}],
			['wording', wording],
		]),
		profiles,
		checkpointPath: ':memory:',
		makeImage() {},
		catalog: {
			search: async ({ query, quickerThanIds, filters }) => {
				if (query === 'italian dinner') return [recipeSummary(slow)];
				assert.deepEqual(quickerThanIds, [slow.id]);
				assert.deepEqual(filters.include, ['chicken']);
				return [untimed, recipeSummary(quick), recipeSummary(slow)];
			},
		},
	});
	try {
		const profileId = randomUUID();
		const threadId = profiles.createThread(profileId);
		await service.chat({ profileId, threadId, message: 'Quiero una cena italiana.' });
		const result = await service.chat({ profileId, threadId, message: '¿Tienes algo más rápido?' });
		assert.deepEqual(result.options.map(({ id }) => id), [quick.id]);
		assert.equal(result.toolCalls, 1);
	} finally {
		service.close();
		profiles.close();
	}
});

test('compares named recipes from an earlier shortlist and reuses the pair on follow-up', async () => {
	const profiles = openProfiles(':memory:');
	const profileId = randomUUID();
	const threadId = profiles.createThread(profileId);
	const checkComparison = ({ comparisons }) => {
		assert.deepEqual(comparisons.records.map(({ id }) => id), [quick.id, slow.id]);
		assert.deepEqual(comparisons.sameKindTimes.map(({ minutes }) => minutes), [12, 40]);
		assert.equal(comparisons.shorterRecipeId, quick.id);
		return { reply: 'El primero se cocina a fuego lento durante menos tiempo.', titles: [], reasons: [] };
	};
	const provider = mockProvider([
		['route', route('discover')],
		['decide', { action: 'search', query: 'chicken', ids: [] }],
		['decide', { action: 'finish', query: '', ids: [quick.id, slow.id] }],
		['wording', wording],
		['route', route('discover')],
		['decide', { action: 'search', query: 'salmon', ids: [] }],
		['decide', { action: 'finish', query: '', ids: [salmon.id] }],
		['wording', { reply: 'Aquí tienes salmón.', titles: [], reasons: [] }],
		['route', ({ previous }) => {
			assert.deepEqual(previous.shortlist.map(({ id }) => id), [salmon.id]);
			assert.ok(previous.recentRecipes.some(({ id }) => id === slow.id));
			return route('compare', { compareIds: [quick.id, slow.id] });
		}],
		['wording', checkComparison],
		['route', route('compare')],
		['wording', checkComparison],
	]);
	const service = createChatService({
		provider,
		profiles,
		checkpointPath: ':memory:',
		catalog: {
			search: async ({ query }) => (query === 'chicken' ? [quick, slow] : [salmon]).map(recipeSummary),
			get: async (ids) => ids.map((id) => recipes.find((recipe) => recipe.id === id)),
		},
	});
	try {
		const chat = (message) => service.chat({ message, profileId, threadId });
		await chat('Quiero pollo.');
		await chat('Prefiero salmón.');
		await chat('Compara el pollo al limón y el pollo cacciatore.');
		await chat('¿Cuál de los dos es más rápido?');
	} finally {
		service.close();
		profiles.close();
	}
});

test('concurrent and later image requests reuse the cached file', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'tasty-image-'));
	try {
		let requests = 0;
		const image = imageService(directory, {
			async image() {
				requests++;
				return Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
			},
		});
		const [first, second] = await Promise.all([image(quick), image(quick)]);
		assert.equal(first, second);
		assert.equal(await image(quick), first);
		assert.equal(requests, 1);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
