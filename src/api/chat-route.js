import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const MAX_MESSAGE_LENGTH = 1800;
const PROFILE_COOKIE_NAME = 'tasty_profile';
const PROFILE_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const PROFILE_COOKIE_PATTERN = new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE_NAME}=([^;]+)`);

const profileIdSchema = z.uuid();
const chatRequest = z.object({
	message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
	threadId: z.uuid().nullish(),
});

export function createChatHandler({ profiles, service, getReadinessError }) {
	return async function handleChat(req, res) {
		const request = chatRequest.safeParse(req.body);
		if (!request.success) return res.status(400).json({ error: 'invalid_message' });

		const readinessError = getReadinessError();
		if (readinessError) return res.status(503).json({ error: readinessError });

		const profileId = getBrowserProfile(req, res);
		const { message, threadId } = request.data;
		if (threadId && !profiles.ownsThread(profileId, threadId)) {
			return res.status(404).json({ error: 'thread_not_found' });
		}

		const reply = await service.chat({
			profileId,
			threadId: threadId ?? profiles.createThread(profileId),
			message,
		});
		return res.json(reply);
	};
}

function getBrowserProfile(req, res) {
	const cookie = PROFILE_COOKIE_PATTERN.exec(req.headers.cookie ?? '')?.[1];
	const profile = profileIdSchema.safeParse(cookie);
	if (profile.success) return profile.data;

	const profileId = randomUUID();
	res.cookie(PROFILE_COOKIE_NAME, profileId, {
		httpOnly: true,
		sameSite: 'strict',
		maxAge: PROFILE_COOKIE_MAX_AGE_MS,
	});
	return profileId;
}
