/** LOR-2284: the recap's decisions, one at a time as in the queue (RD8, guardrail 1). */
import { inView } from '#lib/components/proposals/decision-keys.ts';
import {
	Decisions,
	type DecisionRow
} from '#lib/components/proposals/decisions.svelte.ts';
import type { InlineDecision } from '#lib/proposals/inline.ts';
import type { EditableText } from '#lib/server/decision-card.ts';
import type { Locale } from '#lib/i18n/index.ts';

export class Evening {
	/** The card whose words are being rewritten. */
	editing = $state<string | null>(null);
	readonly decisions: Decisions<DecisionRow>;

	constructor(
		rows: DecisionRow[],
		hooks: {
			universeSlug: () => string;
			locale: () => Locale;
			/** The version of the card on screen, which an accept sends back. */
			version: (id: string) => number | undefined;
			/** Reads the page again: a decision changes versions and what players would read. */
			reload: () => void;
		}
	) {
		const element = (id: string) =>
			document.querySelector<HTMLElement>(`[data-recap-card="${CSS.escape(id)}"]`);
		this.decisions = new Decisions<DecisionRow>(rows, {
			universeSlug: hooks.universeSlug,
			locale: hooks.locale,
			seen: (row) => hooks.version(row.id),
			readable: (row) => {
				const card = element(row.id);
				return card !== null && inView(card.getBoundingClientRect(), window.innerHeight);
			},
			focus: () => {
				const card = this.decisions.currentId ? element(this.decisions.currentId) : null;
				card?.focus({ preventScroll: true });
				card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
			},
			decided: () => this.decisions.arrived(),
			written: hooks.reload,
			changed: () => {
				hooks.reload();
				return Promise.resolve(undefined);
			},
			edited: hooks.reload
		});
	}

	row(id: string): DecisionRow | undefined {
		return this.decisions.rows.find((row) => row.id === id);
	}

	look(id: string): void {
		if (this.decisions.currentId !== id) this.decisions.select(id);
	}

	async decide(id: string, action: InlineDecision, extra?: { sameAsId?: string }): Promise<void> {
		this.look(id);
		await this.decisions.decide(action, extra);
	}

	async save(id: string, edit: EditableText): Promise<void> {
		this.look(id);
		await this.decisions.edit(id, edit);
		if (!this.decisions.failure) this.editing = null;
	}

	/** The queue's keys, and E to rewrite the card in view. */
	onkeydown = (event: KeyboardEvent): void => {
		const target = event.target as HTMLElement | null;
		const typing = target?.closest?.('input, textarea, select, [contenteditable]');
		const current = this.decisions.current;
		if (
			!typing &&
			event.key.toLowerCase() === 'e' &&
			!event.metaKey &&
			!event.ctrlKey &&
			current?.outcome === 'pending'
		) {
			event.preventDefault();
			this.editing = current.id;
			return;
		}
		this.decisions.onKeydown(event);
	};
}
