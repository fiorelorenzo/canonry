/**
 * The table's quick note until the server has it (LOR-2253). It lives in the field and in this
 * device's storage, so a lost network, a refusal or a reload keeps it, and it is sent again only
 * when the GM presses.
 */
import type { WriteResult } from './table-write.ts';
import type { EntityRef } from './types';

export interface NoteDraft {
	note: string;
	targetEntityId: string | null;
	/** Kept so the field can still name its entry before the list of entries is back. */
	targetName: string;
	/** Why the last send did not arrive, `null` while nothing failed. */
	failed: string | null;
	/** What the server knows these words by, from their first send until they change. */
	clientId: string | null;
}

const empty = (): NoteDraft => ({
	note: '',
	targetEntityId: null,
	targetName: '',
	failed: null,
	clientId: null
});

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class NoteOutbox {
	draft = $state<NoteDraft>(empty());
	sending = $state(false);
	readonly #key: string;
	readonly #storage: () => Store | null;

	/** Per account and world, so two accounts on one device never read each other's. */
	constructor(
		userId: string,
		universeSlug: string,
		storage: () => Store | null = () => localStorage
	) {
		this.#key = `canonry:table-note:${userId}:${universeSlug}`;
		this.#storage = storage;
	}

	/** Brings back what this device kept. True when it holds a note that did not arrive. */
	restore(): boolean {
		try {
			const kept = this.#storage()?.getItem(this.#key);
			if (kept) this.draft = { ...empty(), ...(JSON.parse(kept) as Partial<NoteDraft>) };
		} catch {
			// Storage off or unreadable: the field is all there is.
		}
		return this.draft.failed !== null;
	}

	edit(change: Partial<NoteDraft>): void {
		const next = { ...this.draft, ...change };
		// Other words, or about another entry, are another note.
		if (next.note !== this.draft.note || next.targetEntityId !== this.draft.targetEntityId) {
			next.clientId = null;
		}
		this.draft = next;
		this.#keep();
	}

	/** The form opens: on the entry whose note button was pressed, else where the party is. Words
	 * already written keep the entry they are about. */
	about(pressed: EntityRef | null, place: EntityRef | null): void {
		if (!pressed && this.draft.note.trim() && this.draft.targetEntityId) return;
		const to = pressed ?? place;
		this.edit({ targetEntityId: to?.id ?? null, targetName: to?.name ?? '' });
	}

	discard(): void {
		this.draft = empty();
		this.#keep();
	}

	/** True once the server has it. What failed stays, with why. */
	async send(
		write: (body: {
			targetEntityId: string;
			note: string;
			clientId: string;
		}) => Promise<WriteResult>,
		reason: { offline: string; refused: string }
	): Promise<boolean> {
		const { targetEntityId, note } = this.draft;
		if (!targetEntityId || !note.trim() || this.sending) return false;
		this.sending = true;
		try {
			const clientId = this.draft.clientId ?? crypto.randomUUID();
			this.edit({ clientId });
			const result = await write({ targetEntityId, note: note.trim(), clientId });
			if (result.ok) {
				// What was typed while it was on its way is a note of its own.
				if (this.draft.note === note) this.discard();
				else this.edit({ failed: null });
				return true;
			}
			this.edit({ failed: result.offline ? reason.offline : (result.message ?? reason.refused) });
			return false;
		} finally {
			this.sending = false;
		}
	}

	#keep(): void {
		try {
			if (this.draft.note) this.#storage()?.setItem(this.#key, JSON.stringify(this.draft));
			else this.#storage()?.removeItem(this.#key);
		} catch {
			// Same as `restore`.
		}
	}
}

/** Who a note can be about: the place the party is at first, which is the default, then this
 * session, whoever is here, and every other entry of the world. */
export function noteTargets(
	place: EntityRef | null,
	session: EntityRef | null,
	here: readonly EntityRef[],
	entries: readonly EntityRef[]
): EntityRef[] {
	const all = [place, session, ...here, ...entries].filter((entry) => entry !== null);
	// The first mention of an entry wins, so the order above is the order of the list.
	const first = Object.fromEntries(all.toReversed().map((entry) => [entry.id, entry]));
	return all.filter((entry) => first[entry.id] === entry);
}
