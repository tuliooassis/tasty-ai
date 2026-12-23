import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function openProfiles(path) {
	const db = new DatabaseSync(path);
	db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, preference TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, owner TEXT NOT NULL);
  `);
	const get = db.prepare('SELECT preference FROM profiles WHERE id = ?');
	const put = db.prepare(
		'INSERT INTO profiles VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET preference = excluded.preference',
	);
	const addThread = db.prepare('INSERT INTO threads VALUES (?, ?)');
	const findThread = db.prepare('SELECT owner FROM threads WHERE id = ?');
	return {
		get: (id) => get.get(id)?.preference ?? '',
		set: (id, text) => put.run(id, text),
		createThread(profileId) {
			const threadId = randomUUID();
			addThread.run(threadId, profileId);
			return threadId;
		},
		ownsThread: (profileId, threadId) => findThread.get(threadId)?.owner === profileId,
		close: () => db.close(),
	};
}
