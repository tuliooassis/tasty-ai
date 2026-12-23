import { labelsFor } from './chat-labels.js';

const $ = (selector) => document.querySelector(selector);
const messages = $('#messages');
const editor = $('#message');
const activity = $('#activity');
const send = $('#send');
const reset = $('#reset');
const STORAGE_KEY = 'tasty-chat';

function savedChat() {
	try {
		return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? {};
	} catch {
		return {};
	}
}

let { threadId = null, language = 'en', history = [] } = savedChat();
let busy = false;
const labels = () => labelsFor(language);

function syncActions() {
	const currentOptions = messages.querySelector('.options[data-current]');
	const currentRecipe = messages.querySelector('.recipe[data-current]');
	for (const button of messages.querySelectorAll('button')) {
		button.disabled = busy || !(currentOptions?.contains(button) || currentRecipe?.contains(button));
	}
}

function localize() {
	const text = labels();
	document.documentElement.lang = language;
	$('#reset-label').textContent = text.newChat;
	$('#message-label').textContent = text.message;
	editor.placeholder = text.placeholder;
	send.setAttribute('aria-label', text.send);
	messages.setAttribute('aria-label', text.conversation);
}

function element(tag, text, className) {
	const node = document.createElement(tag);
	if (text) node.textContent = text;
	if (className) node.className = className;
	return node;
}

function appendUser(message) {
	const bubble = element('article', null, 'bubble user');
	bubble.append(element('p', message));
	bubble.dir = 'auto';
	messages.append(bubble);
	return bubble;
}

function chatButton(label, message) {
	const button = element('button', label);
	button.type = 'button';
	button.addEventListener('click', () => submit(message));
	return button;
}

function renderOptions(options, text) {
	const list = element('div', null, 'options');
	list.dataset.current = '';
	for (const [index, option] of options.entries()) {
		const position = index + 1;
		const card = element('section', null, 'option');
		card.append(element('h2', `${position}. ${option.title}`), element('p', option.reason));
		card.append(chatButton(text.choose, text.select(position)));
		list.append(card);
	}
	return list;
}

function renderRecipe(recipe, text) {
	const card = element('section', null, 'recipe');
	messages.querySelector('.recipe[data-current]')?.removeAttribute('data-current');
	card.dataset.current = '';
	const body = element('div', null, 'recipe-body');
	if (recipe.imageUrl) {
		const image = element('img');
		image.src = recipe.imageUrl;
		image.alt = recipe.title;
		image.loading = 'lazy';
		card.append(image);
	}
	body.append(element('h2', recipe.title));
	if (recipe.totalMinutes !== null) {
		body.append(
			element(
				'p',
				new Intl.NumberFormat(language, { style: 'unit', unit: 'minute' }).format(
					recipe.totalMinutes,
				),
			),
		);
	}
	if (!recipe.imageUrl) {
		body.append(element('p', recipe.imageNotice));
		body.append(chatButton(text.retry, text.retryMessage));
	}
	for (const [title, listTag, items] of [
		[text.ingredients, 'ul', recipe.ingredients],
		[text.directions, 'ol', recipe.directions],
	]) {
		const list = element(listTag);
		list.append(...items.map((item) => element('li', item)));
		body.append(element('h3', title), list);
	}
	if (recipe.sourceUrl) {
		const source = element('a', text.source);
		source.href = recipe.sourceUrl;
		source.target = '_blank';
		source.rel = 'noopener noreferrer';
		body.append(source);
	}
	card.append(body);
	return card;
}

function appendAssistant(payload) {
	const text = labels();
	const bubble = element('article', null, 'bubble assistant');
	bubble.lang = payload.language ?? language;
	bubble.dir = 'auto';
	if (payload.reply) bubble.append(element('p', payload.reply));
	if (payload.options.length || payload.action === 'discover') {
		messages.querySelector('.options[data-current]')?.removeAttribute('data-current');
	}
	if (payload.options.length) bubble.append(renderOptions(payload.options, text));
	if (payload.recipe) bubble.append(renderRecipe(payload.recipe, text));
	messages.append(bubble);
	return bubble;
}

function save() {
	try {
		sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ threadId, language, history }));
	} catch {}
}

function showConversation(show) {
	$('#welcome').hidden = show;
	messages.hidden = !show;
}

function jumpTo(node) {
	requestAnimationFrame(() => node.scrollIntoView({ block: 'start' }));
}

async function submit(message) {
	if (busy || !message.trim()) return;
	busy = true;
	reset.disabled = send.disabled = true;
	showConversation(true);
	syncActions();
	const user = appendUser(message);
	jumpTo(user);
	activity.textContent = labels().working;
	editor.value = '';
	try {
		const response = await fetch('/api/chat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ message, threadId }),
		});
		const payload = await response.json();
		if (!response.ok) throw new Error(payload.error);
		threadId = payload.threadId;
		language = payload.language ?? language;
		localize();
		history.push({ message, payload });
		save();
		jumpTo(appendAssistant(payload));
		activity.textContent = '';
	} catch (error) {
		const text = labels();
		activity.textContent =
			{
				provider_not_configured: text.setup,
				catalog_not_imported: text.catalog,
				thread_not_found: text.retryThread,
			}[error.message] ?? text.unavailable;
		user.remove();
		editor.value = message;
		if (!history.length) showConversation(false);
	} finally {
		busy = reset.disabled = send.disabled = false;
		syncActions();
	}
}

$('#composer').addEventListener('submit', (event) => {
	event.preventDefault();
	submit(editor.value.trim());
});
editor.addEventListener('keydown', (event) => {
	if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
		event.preventDefault();
		submit(editor.value.trim());
	}
});
document.querySelectorAll('.suggestions button').forEach((button) => {
	button.addEventListener('click', () => {
		editor.value = button.textContent;
		editor.focus();
	});
});
reset.addEventListener('click', () => {
	threadId = null;
	language = 'en';
	history = [];
	messages.replaceChildren();
	activity.textContent = '';
	editor.value = '';
	showConversation(false);
	localize();
	save();
	editor.focus();
});
localize();
showConversation(history.length > 0);
for (const turn of history) {
	appendUser(turn.message);
	appendAssistant(turn.payload);
}
syncActions();
