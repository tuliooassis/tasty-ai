import { fileURLToPath } from 'node:url';
import express from 'express';
import { createChatHandler } from './chat-route.js';

const JSON_BODY_LIMIT = '12kb';
const IMAGE_CACHE_MAX_AGE = '365d';
const clientDir = fileURLToPath(new URL('../client/', import.meta.url));

export function createHttpApp({ profiles, service, imageDir, getReadinessError = () => null }) {
	const app = express();
	app.disable('x-powered-by');
	app.use(express.json({ limit: JSON_BODY_LIMIT }));
	app.use(
		'/images',
		express.static(imageDir, { immutable: true, maxAge: IMAGE_CACHE_MAX_AGE, index: false }),
	);
	app.use(express.static(clientDir));
	app.get('/api/health', (_req, res) => res.json({ ready: !getReadinessError() }));
	app.post('/api/chat', createChatHandler({ profiles, service, getReadinessError }));
	app.use(handleApiError);
	return app;
}

function handleApiError(error, _req, res, next) {
	if (res.headersSent) return next(error);
	if (error.status === 409) return res.status(409).json({ error: 'turn_in_progress' });
	if (error.status === 400 || error.status === 413) {
		return res.status(error.status).json({ error: 'invalid_message' });
	}
	console.error(error.message);
	return res.status(502).json({ error: 'chat_unavailable' });
}
