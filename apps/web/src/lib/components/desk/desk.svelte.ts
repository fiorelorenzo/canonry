/**
 * The desk's state on this device (LOR-2283): the local copy of the world, the evening as filed
 * and what still waits to be sent, and what the screen covers.
 */
import { lastUndoable, reduce, type Action, type Deed, type Evening } from '#lib/desk/evening.ts';
import { DeskQueue, type Sent, type Waiting } from '#lib/desk/queue.ts';
import { indexWorld, type DeskWorld, type WorldIndex } from '#lib/desk/world.ts';
import { reachable, tableWrite } from '#lib/components/table/table-write.ts';

export interface DeskLoad {
	universeSlug: string;
	userId: string;
	/** The running evening's id, `null` between evenings. */
	eveningId: string | null;
	filed: Action[];
}

const WORLD_RETRY_MS = 5_000;

// A set to look ids up in, never state anything draws from.
const idsOf = (actions: readonly Action[]) => new Set(actions.map((action) => action.id));

export class DeskState {
	world = $state.raw<WorldIndex | null>(null);
	waiting = $state.raw<Waiting[]>([]);
	offline = $state(false);
	/** A screen the players can see. Kept on this device, so a reload stays covered. */
	safe = $state(false);
	/** Refused by the server, said once on screen. */
	refused = $state<string | null>(null);
	#filed = $state.raw<Action[]>([]);
	#eveningId = $state<string | null>(null);
	#queue: DeskQueue;
	#worldAsked = 0;
	#worldTimer: ReturnType<typeof setTimeout> | undefined;
	readonly slug: string;
	readonly #coverKey: string;
	/** Reloads the page's data: an evening started or ended. */
	readonly #moved: () => void;

	constructor(load: DeskLoad, moved: () => void) {
		this.slug = load.universeSlug;
		this.#coverKey = `canonry:desk-cover:${load.userId}:${load.universeSlug}`;
		this.#moved = moved;
		this.#filed = load.filed;
		this.#eveningId = load.eveningId;
		this.#queue = new DeskQueue({
			userId: load.userId,
			universeSlug: load.universeSlug,
			send: (action) => this.#send(action),
			changed: (waiting, filed) => this.#changed(waiting, filed)
		});
	}

	/** In the browser only: what this device kept, and the world. */
	open(): void {
		try {
			this.safe = localStorage.getItem(this.#coverKey) === '1';
		} catch {
			// Storage off: the screen starts uncovered.
		}
		this.#queue.restore();
		if (!navigator.onLine) this.offline = true;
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
		const filed = idsOf(this.#filed);
		return [
			...this.#filed.filter((action) => action.evening === id),
			...this.waiting
				.filter((one) => one.action.evening === id && one.refused === null)
				.map((one) => one.action)
				.filter((action) => !filed.has(action.id))
		];
	});

	evening = $derived.by((): Evening => reduce(this.actions));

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
		if (action.kind !== 'roll' && action.kind !== 'next') this.#worldSoon(action);
	}

	cover(on: boolean): void {
		this.safe = on;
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
			if (asked === this.#worldAsked) this.world = indexWorld(world);
		} catch {
			if (asked !== this.#worldAsked) return;
			this.offline = true;
			if (!this.world) {
				this.#worldTimer = setTimeout(() => void this.readWorld(), WORLD_RETRY_MS);
			}
		}
	}

	destroy(): void {
		clearTimeout(this.#worldTimer);
	}

	/** Only what changes entries, or what players have, needs the world read again. */
	#worldSoon(action: Action): void {
		if (!['reveal', 'hide', 'keepMade', 'start', 'place', 'undo'].includes(action.kind)) return;
		clearTimeout(this.#worldTimer);
		this.#worldTimer = setTimeout(() => void this.readWorld(), 150);
	}

	async #send(action: Action): Promise<Sent> {
		const result = await tableWrite(`/w/${this.slug}/table/log`, action);
		if (result.ok) {
			this.offline = false;
			const { actions } = (await result.response.json()) as { actions: Action[] };
			return { ok: true, actions };
		}
		if (result.offline || result.status >= 500) {
			this.offline = true;
			return { ok: false, offline: true };
		}
		const message = result.message ?? String(result.status);
		this.refused = message;
		// A reveal that cannot be undone any more is not something to try again.
		if (action.kind === 'undo') queueMicrotask(() => this.#queue.drop(action.id));
		return { ok: false, offline: false, message };
	}

	#changed(waiting: Waiting[], filed: Action[]): void {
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
	}
}
