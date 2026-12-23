import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

export const dataDir = resolve(process.env.DATA_DIR ?? 'data');
export const recipeDbPath = join(dataDir, 'recipes.sqlite');
export const sessionDbPath = join(dataDir, 'sessions.sqlite');
export const imageDir = join(dataDir, 'images');

export const EMBEDDING_DIMENSIONS = 1536;

export const models = {
	chat: 'google/gemini-2.5-flash-lite',
	embedding: 'openai/text-embedding-3-small',
	image: 'black-forest-labs/flux.2-klein-4b',
	judge: 'openai/gpt-5-mini',
};

export function prepareDataDir() {
	mkdirSync(imageDir, { recursive: true });
}
