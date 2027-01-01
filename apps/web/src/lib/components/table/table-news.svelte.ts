/**
 * What the table screen shows as it changes: who is here, the place and what arrived. It starts
 * from what the page loaded and takes the stream's news on top. A new connection replays the
 * stream's whole log, which is history the load already reflects, so that changes nothing
 * (LOR-2253): the load alone says what of this evening still waits.
 */
import type { Messages } from '#lib/i18n/messages.ts';
import type { TableStreamMessage } from './stream-client.ts';
import type { Arrival, PinCard, ProposalSummary } from './types';

interface Place {
	placeEntityId: string | null;
	placeRevealed: boolean;
	placePartial: boolean;
	placeNamesHeld: number;
	placePlot: string[];
}

export interface TableSeed<C extends Place> {
	pins: PinCard[];
	context: C | null;
	arrivals: Arrival[];
	/** The id of the last stream event the load reflects. */
	streamHead: number;
}

export type TableNewsEvent =
	| { kind: 'refresh' }
	/** `waiting` is how many of the evening's the server counted. */
	| { kind: 'ended'; waiting: number }
	| { kind: 'drafting' }
	| { kind: 'failed'; action: 'npc' | 'location'; reason: string | null }
	| { kind: 'arrived'; arrival: Arrival }
	/** A draft this page does not list, which still ends the wait for one. */
	| { kind: 'drafted' };

export class TableNews<C extends Place> {
	pins = $state.raw<PinCard[]>([]);
	context = $state.raw<C | null>(null);
	arrivals = $state.raw<Arrival[]>([]);
	#loadedUpTo = 0;

	constructor(seed: TableSeed<C>) {
		this.load(seed);
	}

	load(seed: TableSeed<C>): void {
		this.pins = seed.pins;
		this.context = seed.context;
		this.arrivals = seed.arrivals;
		this.#loadedUpTo = seed.streamHead;
	}

	markRevealed(entityId: string): void {
		this.pins = this.pins.map((pin) =>
			pin.entityId === entityId
				? { ...pin, revealed: true, partial: false, namesHeld: 0, plot: [] }
				: pin
		);
		if (this.context && this.context.placeEntityId === entityId) {
			this.context = {
				...this.context,
				placeRevealed: true,
				placePartial: false,
				placeNamesHeld: 0,
				placePlot: []
			};
		}
	}

	apply(message: TableStreamMessage): TableNewsEvent | null {
		if (message.id <= this.#loadedUpTo) return null;
		switch (message.type) {
			// Someone moved the party: the place, the people and the sound all follow.
			case 'context':
			case 'prepared':
				return { kind: 'refresh' };
			case 'session-ended':
				return { kind: 'ended', waiting: (message.data as { waiting: number }).waiting };
			case 'quick-action': {
				const payload = message.data as {
					action: 'npc-here' | 'create-child-location';
					status?: string;
					reason?: string;
				};
				if (payload.status === 'drafting') return { kind: 'drafting' };
				if (payload.status !== 'failed') return null;
				return {
					kind: 'failed',
					action: payload.action === 'npc-here' ? 'npc' : 'location',
					reason: payload.reason ?? null
				};
			}
			case 'proposal': {
				const payload = message.data as ProposalSummary;
				const key = `proposal:${payload.proposalId}`;
				if (payload.via === 'quick-note') {
					return this.#arrive({
						key,
						type: 'note',
						name: payload.targetName ?? '',
						onlyYou: payload.targetOnlyYou === true
					});
				}
				if (payload.via === 'create-child-location') {
					return this.#arrive({ key, type: 'location' });
				}
				if (!payload.draft) return { kind: 'drafted' };
				return this.#arrive({
					key,
					type: 'draft',
					draft: payload.draft,
					scaffold: payload.drafted === 'scaffold'
				});
			}
			case 'reveal': {
				const payload = message.data as { entityId: string; name: string; older?: boolean };
				this.markRevealed(payload.entityId);
				return this.#arrive({
					key: `reveal:${payload.entityId}`,
					type: 'reveal',
					name: payload.name,
					older: payload.older === true
				});
			}
			default:
				return null;
		}
	}

	/** Newest first, and once: the load may already hold what the stream is about to say. */
	#arrive(arrival: Arrival): TableNewsEvent {
		this.arrivals = [arrival, ...this.arrivals.filter((held) => held.key !== arrival.key)];
		return { kind: 'arrived', arrival };
	}
}

/** What a line of "Arrived now" says, and what the toast says when it lands. */
export function arrivalText(arrival: Arrival, t: Messages['table']): string {
	switch (arrival.type) {
		case 'note':
			return t.arrivals.noteSaved(arrival.onlyYou ? t.onlyYouNamed(arrival.name) : arrival.name);
		case 'location':
			return t.home.savedAsProposal(t.actionLabels.createChildLocation);
		case 'reveal':
			return arrival.older
				? t.home.revealedOlder(arrival.name)
				: t.home.markedRevealed(arrival.name);
		case 'draft':
			return arrival.scaffold
				? t.home.savedAsProposalScaffold(t.actionLabels.npcHere)
				: t.home.savedAsProposal(t.actionLabels.npcHere);
	}
}
