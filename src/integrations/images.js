import { constants } from 'node:fs';
import { access, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { models } from '../config.js';
import { sha256 } from '../catalog/recipes.js';

const IMAGE_PROMPT_VERSION = 'dish-photo-v1';
const MAX_RECIPE_PROMPT_LENGTH = 2800;
const SUPPORTED_IMAGE_EXTENSIONS = ['png', 'jpg', 'webp'];
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_SIGNATURE = Buffer.from([255, 216, 255]);

function imageType(bytes) {
	if (bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'png';
	if (bytes.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE)) return 'jpg';
	if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
	throw new Error('OpenRouter image format was not recognized');
}

export function imageService(directory, provider) {
	const pending = new Map();

	async function findOrGenerateImage(key, recipe) {
		for (const extension of SUPPORTED_IMAGE_EXTENSIONS) {
			const filename = `${key}.${extension}`;
			try {
				await access(join(directory, filename), constants.R_OK);
				return filename;
			} catch (error) {
				if (error.code !== 'ENOENT') throw error;
			}
		}

		const { title, ingredients, directions } = recipe;
		const description = JSON.stringify({ title, ingredients, directions }).slice(
			0,
			MAX_RECIPE_PROMPT_LENGTH,
		);
		const prompt = [
			'Editorial food photography of the finished plated dish, natural light, no text.',
			`Depict this exact recipe and avoid adding ingredients: ${description}`,
		].join(' ');
		const bytes = await provider.image(prompt);
		const filename = `${key}.${imageType(bytes)}`;
		const temporary = join(directory, `${key}-${randomUUID()}.tmp`);
		await writeFile(temporary, bytes);
		await rename(temporary, join(directory, filename));
		return filename;
	}

	return async function recipeImage(recipe) {
		const key = sha256(JSON.stringify([recipe.id, models.image, IMAGE_PROMPT_VERSION]));
		const existing = pending.get(key);
		if (existing) return existing;

		const task = findOrGenerateImage(key, recipe)
			.then((filename) => `/images/${filename}`)
			.finally(() => pending.delete(key));
		pending.set(key, task);
		return task;
	};
}
