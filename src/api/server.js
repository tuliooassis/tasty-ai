import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createLazyCatalogClient } from '../mcp/catalog-client.js';
import { createChatService } from '../chat/chat-service.js';
import { dataDir, imageDir, prepareDataDir, recipeDbPath, sessionDbPath } from '../config.js';
import { createHttpApp } from './http-app.js';
import { imageService } from '../integrations/images.js';
import { createOpenRouter } from '../integrations/openrouter.js';
import { openProfiles } from '../chat/sessions.js';
import { generation, recordGeneration, startTelemetry } from '../integrations/telemetry.js';

const LISTEN_HOST = '127.0.0.1';
const DEFAULT_PORT = 3000;
const CHECKPOINT_DB_FILENAME = 'checkpoints.sqlite';

const telemetry = startTelemetry({ terminal: true });
prepareDataDir();

const profiles = openProfiles(sessionDbPath);
const provider = createOpenRouter({ generation, record: recordGeneration });
const catalog = createLazyCatalogClient();
const service = createChatService({
	provider,
	catalog,
	makeImage: imageService(imageDir, provider),
	profiles,
	checkpointPath: join(dataDir, CHECKPOINT_DB_FILENAME),
});
const app = createHttpApp({ profiles, service, imageDir, getReadinessError });
const server = app.listen(Number(process.env.PORT ?? DEFAULT_PORT), LISTEN_HOST, () => {
	console.log(`TastyAI is listening at http://${LISTEN_HOST}:${server.address().port}`);
});

function getReadinessError() {
	if (!process.env.OPENROUTER_API_KEY) return 'provider_not_configured';
	if (!existsSync(recipeDbPath)) return 'catalog_not_imported';
	return null;
}

function shutdown() {
	server.close(async () => {
		try {
			await catalog.close();
			service.close();
			profiles.close();
			await telemetry?.shutdown();
		} catch (error) {
			console.error(error.message);
			process.exitCode = 1;
		}
	});
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
