/**
 * The conversations of a world as the head of the Loremaster shows them (LOR-2286): read when
 * it is drawn, renamed and deleted with the way back. A delete is sent once its way back has
 * gone, or when the page is left.
 */
import { toast } from '#lib/components/ui/toast/index.ts';
import type { AskConversationView } from '#lib/ask/history.ts';
import { turnFromKept } from '#lib/ask/turns.ts';
import { continueConversation } from './conversation.ts';
import {
	forgetDelete,
	sendDelete,
	sendWaitingDeletes,
	waitDelete,
	waitingDeletes
} from './pending-deletes.ts';
import { forgetConversation, quickAskState } from './quick-ask-state.svelte.ts';

export interface ConversationLine {
	id: string;
	name: string;
	/** The GM gave it this name. */
	named: boolean;
	keptAt: string;
}

export interface ConversationWords {
	deleted: string;
	notDeleted: string;
	renamed: string;
}

const base = (world: string) => `/w/${world}/ask/conversations`;

export const conversations = $state<{
	world: string | null;
	all: ConversationLine[];
	/** Gone from the list, and from the database once Undo has. */
	leaving: string[];
}>({ world: null, all: [], leaving: [] });

async function fetchList(world: string, query: string): Promise<ConversationLine[] | null> {
	const q = query ? `?q=${encodeURIComponent(query)}` : '';
	const response = await fetch(`${base(world)}${q}`).catch(() => null);
	if (!response?.ok) return null;
	const body = (await response.json().catch(() => null)) as {
		conversations: ConversationLine[];
	} | null;
	return body?.conversations ?? null;
}

export async function readConversations(world: string): Promise<void> {
	if (conversations.world !== world) {
		conversations.world = world;
		conversations.all = [];
	}
	// Left over from a page that could not send them.
	for (const [id, where] of Object.entries(waitingDeletes())) {
		if (!undoable.has(id)) await sendDelete(id, where);
	}
	const all = await fetchList(world, '');
	if (all && conversations.world === world) conversations.all = all;
}

export const searchConversations = fetchList;

export async function openConversation(world: string, line: ConversationLine): Promise<boolean> {
	const response = await fetch(`${base(world)}/${line.id}`).catch(() => null);
	if (!response?.ok) return false;
	const kept = (await response.json()) as AskConversationView;
	continueConversation(line.id, kept.turns.map(turnFromKept));
	quickAskState.name = line.name;
	return true;
}

async function name(world: string, id: string, value: string | null) {
	await fetch(`${base(world)}/${id}`, {
		method: 'PATCH',
		keepalive: true,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ name: value })
	}).catch(() => null);
	await readConversations(world);
	if (quickAskState.conversationId === id) {
		quickAskState.name = conversations.all.find((line) => line.id === id)?.name ?? null;
	}
}

export async function renameTo(
	world: string,
	line: ConversationLine,
	value: string,
	words: ConversationWords
): Promise<void> {
	const next = value.trim();
	if (!next || next === line.name) return;
	await name(world, line.id, next);
	toast(words.renamed, () => void name(world, line.id, line.named ? line.name : null));
}

/** Deletes whose Undo is still on screen. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing draws it
const undoable = new Set<string>();

globalThis.addEventListener?.('pagehide', () => void sendWaitingDeletes());

const back = (id: string) => {
	undoable.delete(id);
	forgetDelete(id);
	conversations.leaving = conversations.leaving.filter((other) => other !== id);
};

export function deleteWithUndo(
	world: string,
	line: ConversationLine,
	words: ConversationWords
): void {
	const onScreen = quickAskState.conversationId === line.id;
	conversations.leaving.push(line.id);
	undoable.add(line.id);
	waitDelete(line.id, world);
	if (onScreen) forgetConversation(line.id);
	toast(
		words.deleted,
		() => {
			back(line.id);
			if (onScreen) void openConversation(world, line);
		},
		() => {
			if (!undoable.delete(line.id)) return;
			void sendDelete(line.id, world).then((done) => {
				if (done) conversations.all = conversations.all.filter((other) => other.id !== line.id);
				back(line.id);
				if (!done) toast(words.notDeleted);
			});
		}
	);
}
