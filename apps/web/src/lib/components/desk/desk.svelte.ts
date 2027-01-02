/**
 * The desk's state on this device (LOR-2283): the local copy of the world, the evening as filed
 * and what still waits to be sent, and what the screen covers.
 */
import { coveredEvening, coveredWorld } from '#lib/desk/covered.ts';
import {
	lastUndoable,
	onScreen,
	reduce,
	type Action,
	type Deed,
	type Evening
} from '#lib/desk/evening.ts';
import { DeskQueue, type Sent, type Waiting } from '#lib/desk/queue.ts';
import { sendAction } from '#lib/desk/send.ts';
import { indexWorld, type DeskWorld, type WorldIndex } from '#lib/desk/world.ts';
import { reachable } from '#lib/components/table/table-write.ts';
import { deskCoverCookie } from '#lib/theme.ts';

export interface DeskLoad {
	universeSlug: string;
	userId: string;
	/** The running evening's id, `null` between evenings. */
	eveningId: string | null;
	filed: Action[];
	/** The screen was covered when the page was drawn. */
	covered?: boolean;
	/** What the server sent to draw at once, before the whole world is read. */
	first?: DeskWorld | null;
}

/** A question before something that exposes or spends. */
export interface Question {
	title: string;
	body: string;
	confirm: string;
	cost?: { credits: number; what: string; upTo?: boolean };
	/** Confirmed by a press: it neither shows nor spends. */
	plain?: boolean;
	run: () => void | Promise<unknown>;
}

/** What is open above the field. */
export type Panel =
	| { kind: 'entry'; id: string }
	| { kind: 'rules'; page: string }
	| { kind: 'list'; list: 'help' | 'hidden' | 'last' }
	| { kind: 'reveal'; id: string; sentence: string | null }
	| { kind: 'question'; question: Question }
	| { kind: 'answer'; question: string }
	| { kind: 'credits'; title: string; cost: number };

const WORLD_RETRY_MS = 5_000;

// A set to look ids up in, never state anything draws from.
const idsOf = (actions: readonly Action[]) => new Set(actions.map((action) => action.id));

export class DeskState {
	world = $state.raw<WorldIndex | null>(null);
	/** Only what the server drew with is here yet. */
	partial = $state(false);
	waiting = $state.raw<Waiting[]>([]);
	offline = $state(false);
	/** A screen the players can see. Kept on this device, so a reload stays covered. */
	safe = $state(false);
	/** Refused by the server, said once on screen. */
	refused = $state<string | null>(null);
	/** What is open over the desk: here, so that covering the screen closes all of it. */
	panel = $state.raw<Panel | null>(null);
	logOpen = $state(false);
	#filed = $state.raw<Action[]>([]);
	#eveningId = $state<string | null>(null);
	#queue: DeskQueue;
	#worldAsked = 0;
	#worldTimer: ReturnType<typeof setTimeout> | undefined;
	readonly slug: string;
	readonly #coverKey: string;
	readonly #logKey: string;
	/** The server has answered this screen: what it shows of the session is worth keeping. */
	#live = false;
	/** Reloads the page's data: an evening started or ended. */
	readonly #moved: () => void;

	constructor(load: DeskLoad, moved: () => void) {
		this.slug = load.universeSlug;
		this.#coverKey = `canonry:desk-cover:${load.userId}:${load.universeSlug}`;
		this.#logKey = `canonry:desk-log:${load.userId}:${load.universeSlug}`;
		this.#moved = moved;
		this.#filed = load.filed;
		this.#eveningId = load.eveningId;
		this.safe = load.covered ?? false;
		if (load.first) {
			this.world = indexWorld(load.first);
			this.partial = true;
		}
		this.#queue = new DeskQueue({
			userId: load.userId,
			universeSlug: load.universeSlug,
			send: (action) => this.#send(action),
			changed: (waiting, filed, joined) => this.#changed(waiting, filed, joined)
		});
	}

	/** In the browser only: what this device kept, and the world. */
	open(): void {
		try {
			// The copy kept for a reload without a network is drawn covered: what this device
			// says decides, and saying nothing is an open screen.
			const kept = localStorage.getItem(this.#coverKey);
			this.safe =
				kept === '1' ||
				(kept === null && document.cookie.includes(deskCoverCookie(true).split(';')[0]));
		} catch {
			// Storage off: the screen starts uncovered.
		}
		this.#queue.restore();
		window.addEventListener('storage', this.#otherTab);
		// A page opened from the copy kept on this device may not know the server is gone.
		if (!navigator.onLine) this.#away();
		else {
			void reachable().then((answered) => {
				if (!answered) return this.#away();
				this.#live = true;
				this.#keep();
			});
		}
		void this.#queue.flush();
		void this.readWorld();
	}

	/** The page's data came again: what the server has of the evening now. */
	take(load: Pick<DeskLoad, 'eveningId' | 'filed'>): void {
		if (load.eveningId === this.#eveningId) {
			const known = idsOf(load.filed);
			this.#filed = [...load.filed, ...this.#filed.filter((action) => !known.has(action.id))];
		} else {
			this.#filed = load.filed;
		}
		this.#eveningId = load.eveningId;
		this.#keep();
	}

	#away(): void {
		this.offline = true;
		this.#recall();
	}

	/** The session as the server last had it, for a reload without a network: the page kept
	 * for that reload may be older than the session. */
	#keep(): void {
		if (!this.#live) return;
		const evening = this.#eveningId;
		const filed = this.#filed.filter((action) => action.evening === evening);
		try {
			localStorage.setItem(this.#logKey, JSON.stringify({ evening, filed }));
		} catch {
			// Storage off or full: the kept page is all there is.
		}
	}

	#recall(): void {
		let kept: Pick<DeskLoad, 'eveningId' | 'filed'>;
		try {
			const stored = localStorage.getItem(this.#logKey);
			if (!stored) return;
			const { evening, filed } = JSON.parse(stored) as { evening: string | null; filed: Action[] };
			kept = { eveningId: evening, filed };
		} catch {
			return;
		}
		// What was kept wins over the page, which is drawn covered and older.
		const known = idsOf(kept.filed);
		const more =
			kept.eveningId === this.#eveningId
				? this.#filed.filter((action) => !known.has(action.id))
				: [];
		this.#filed = [...kept.filed, ...more];
		this.#eveningId = kept.eveningId;
	}

	/** The evening on screen: the running one, or one started on this device and not sent yet. */
	eveningId = $derived.by((): string | null => {
		if (this.#eveningId) return this.#eveningId;
		const started = this.waiting.findLast((one) => one.action.kind === 'start');
		return started?.action.evening ?? null;
	});

	actions = $derived.by((): Action[] => {
		const id = this.eveningId;
		if (!id) return [];
		return onScreen(
			this.#filed.filter((action) => action.evening === id),
			this.waiting
				.filter((one) => one.action.evening === id && one.refused === null)
				.map((one) => one.action)
		);
	});

	/** What waits for the network before it is true for the players: the entries being hidden
	 * and the reveals being undone. */
	pending = $derived.by(() => {
		// Gathered and returned, never state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const entries = new Set<string>();
		for (const { action, refused } of this.waiting) {
			if (refused !== null) continue;
			if (action.kind === 'hide') entries.add(action.entityId);
			if (action.kind === 'undo') {
				const of = this.#filed.find((one) => one.id === action.of);
				if (of?.kind === 'reveal') entries.add(of.entityId);
			}
		}
		return entries;
	});

	evening = $derived.by((): Evening => reduce(this.actions));

	#covered = $derived(this.safe && this.world ? indexWorld(coveredWorld(this.world.world)) : null);

	/** What the screen draws from: the world and the evening, or their covered projections. */
	index = $derived(this.safe ? this.#covered : this.world);
	shown = $derived(
		this.safe && this.world ? coveredEvening(this.evening, this.world, this.partial) : this.evening
	);

	last = $derived.by(() => lastUndoable(this.evening));

	/** Does a thing: on screen at once, sent when it can be. */
	do(deed: Deed, evening: string | null = this.eveningId): string {
		const action = {
			...deed,
			id: crypto.randomUUID(),
			evening: evening ?? crypto.randomUUID(),
			// A time stamp, not state.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			at: new Date().toISOString()
		} as Action;
		void this.#queue.add(action);
		return action.id;
	}

	/** An action another screen filed, or one the server wrote (a reveal). */
	heard(action: Action): void {
		if (this.#filed.some((one) => one.id === action.id)) return;
		if (action.evening !== this.eveningId) return;
		this.#filed = [...this.#filed, action];
		this.#keep();
		if (action.kind !== 'roll' && action.kind !== 'next') this.#worldSoon(action);
	}

	cover(on: boolean): void {
		this.safe = on;
		if (on) {
			this.panel = null;
			this.logOpen = false;
		}
		// The server draws the next load the same way.
		document.cookie = deskCoverCookie(on);
		try {
			localStorage.setItem(this.#coverKey, on ? '1' : '0');
		} catch {
			// Same as `open`.
		}
	}

	/** Everything done so far is on the server, or the network is gone. */
	sync(): Promise<void> {
		return this.#queue.flush();
	}

	drop(id: string): void {
		this.#queue.drop(id);
	}

	retry(): void {
		void this.#queue.retry();
	}

	/** The browser says the network is back, or a timer asks. */
	async back(): Promise<boolean> {
		if (!(await reachable())) return false;
		this.offline = false;
		this.#live = true;
		await this.#queue.flush();
		void this.readWorld();
		return true;
	}

	/** Reads the world again. The last one stays when the network is gone. */
	async readWorld(): Promise<void> {
		const asked = ++this.#worldAsked;
		try {
			const response = await fetch(`/w/${this.slug}/table/world`, {
				signal: AbortSignal.timeout(20_000)
			});
			if (!response.ok) return;
			const world = (await response.json()) as DeskWorld;
			if (asked !== this.#worldAsked) return;
			this.world = indexWorld(world);
			this.partial = false;
		} catch {
			if (asked !== this.#worldAsked) return;
			this.offline = true;
			if (!this.world || this.partial) {
				this.#worldTimer = setTimeout(() => void this.readWorld(), WORLD_RETRY_MS);
			}
		}
	}

	destroy(): void {
		clearTimeout(this.#worldTimer);
		window.removeEventListener('storage', this.#otherTab);
	}

	readonly #otherTab = (event: StorageEvent) => {
		if (this.#queue.holds(event.key)) this.#queue.restore();
	};

	/** Only what changes entries, or what players have, needs the world read again. */
	#worldSoon(action: Action): void {
		if (!['reveal', 'hide', 'keepMade', 'start', 'place', 'undo'].includes(action.kind)) return;
		clearTimeout(this.#worldTimer);
		this.#worldTimer = setTimeout(() => void this.readWorld(), 150);
	}

	async #send(action: Action): Promise<Sent> {
		const sent = await sendAction(this.slug, action);
		if (sent.ok) {
			this.offline = false;
			this.#live = true;
		} else if (sent.offline) this.offline = true;
		else {
			this.refused = sent.message;
			// A reveal that cannot be undone any more is not something to try again.
			if (action.kind === 'undo') queueMicrotask(() => this.#queue.drop(action.id));
		}
		return sent;
	}

	#changed(waiting: Waiting[], filed: Action[], joined?: string): void {
		// The start found its session already running, on another device or a press before.
		if (joined && joined !== this.#eveningId) {
			this.#eveningId = joined;
			this.#filed = [];
		}
		if (joined) this.#moved();
		// Filed first, so what was waiting is never off the screen between the two.
		if (filed.length) {
			const known = idsOf(this.#filed);
			const fresh = filed.filter((action) => !known.has(action.id));
			if (fresh.length) this.#filed = [...this.#filed, ...fresh];
			for (const action of fresh) {
				if (action.kind === 'start' || action.kind === 'end') this.#moved();
				this.#worldSoon(action);
			}
		}
		this.waiting = waiting;
		if (joined || filed.length) this.#keep();
	}
}
