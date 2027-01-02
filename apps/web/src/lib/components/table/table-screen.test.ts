/** LOR-2253: what the table screen's parts show. */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { KindCatalogue } from '#lib/kinds.ts';
import ActionDock from './ActionDock.svelte';
import InstantSearch from './InstantSearch.svelte';
import { Network } from './network.svelte.ts';
import QuickNoteForm from './QuickNoteForm.svelte';
import { TableSearch } from './table-search.svelte.ts';
import TableMenu from './TableMenu.svelte';
import WhoIsHere from './WhoIsHere.svelte';
import type { PinCard } from './types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('#lib/kinds-context.ts', () => ({
	getKindCatalogue: () => () => new KindCatalogue([], 'en')
}));

const t = messages('en').table;
/** The attribute, not the `disabled:` variants every button's class list holds. */
const DISABLED = /\sdisabled(=""|[\s>])/;

describe('the note form', () => {
	it('keeps the words of a note that did not arrive, says so and offers to send it again', () => {
		const html = render(QuickNoteForm, {
			props: {
				targets: [{ id: 'rat', name: 'The Gilded Rat', slug: 'rat' }],
				draft: {
					note: 'She owes us.',
					targetEntityId: 'rat',
					targetName: 'The Gilded Rat',
					failed: 'no connection',
					clientId: 'note-1'
				},
				locale: 'en',
				onEdit: () => {},
				onSubmit: () => {},
				onCancel: () => {}
			}
		}).body;

		expect(html).toContain('She owes us.');
		expect(html).toContain(t.quickNoteForm.notSaved('no connection'));
		expect(html).toContain(t.quickNoteForm.tryAgain);
	});
});

describe('a search result', () => {
	it('opens from anywhere on its row, its excerpt included', async () => {
		const answer = (async () =>
			Response.json({
				lane: 'instant',
				hits: [
					{
						id: 'a',
						slug: 'corvin-ashe',
						name: 'Corvin Ashe',
						type: 'character',
						excerpt: 'Factor of The Ashen Ledger.'
					}
				],
				rules: []
			})) as typeof fetch;
		const search = new TableSearch('row-world', new Network(), answer);
		search.query = 'Corv';
		await search.run();

		const html = render(InstantSearch, {
			props: { universeSlug: 'row-world', locale: 'en', aiOff: false, search }
		}).body;

		const link = html.match(/<a [^>]*table\/e\/corvin-ashe[\s\S]*?<\/a>/)![0];
		expect(link).toContain('Factor of The Ashen Ledger.');
	});
});

describe('the eye', () => {
	const pin = (entityId: string, over: Partial<PinCard>): PinCard => ({
		entityId,
		name: entityId,
		type: 'character',
		slug: entityId,
		hopDistance: 1,
		via: null,
		warm: { status: 'missing' },
		knows: [],
		revealed: false,
		partial: false,
		plot: [],
		onlyYou: false,
		pending: null,
		...over
	});

	const eyes = (pins: PinCard[]) =>
		render(WhoIsHere, {
			props: {
				pins,
				universeSlug: 'reach',
				locale: 'en',
				canReveal: true,
				sessionKept: false,
				revealing: null,
				onReveal: () => {},
				onNote: () => {}
			}
		}).body.match(/<button[^>]*data-reveal[^>]*>/g)!;

	it('does not ask again about an entry the players know, nor about one only the GM sees', () => {
		const [known, kept, unknown] = eyes([
			pin('Sennah', { revealed: true }),
			pin('Corvin', { onlyYou: true }),
			pin('Iselde', {})
		]);

		expect(known).toMatch(DISABLED);
		expect(known).toContain(`aria-label="${t.who.known('Sennah')}"`);
		expect(kept).toMatch(DISABLED);
		expect(unknown).not.toMatch(DISABLED);
	});

	it('of the place in the dock does nothing once known, and says why', () => {
		const dock = (placeKnown: boolean, placeOnlyYou = false) =>
			render(ActionDock, {
				props: {
					universeSlug: 'valdoria',
					placeId: 'rat',
					placeSlug: 'the-gilded-rat',
					placeName: 'The Gilded Rat',
					locale: 'en',
					canReveal: true,
					sessionKept: false,
					revealing: false,
					placeKnown,
					placeOnlyYou,
					placePartial: false,
					placePlot: [],
					npcPending: false,
					npcPrice: 0,
					locationPending: false,
					aiOff: false,
					noteOpen: false,
					noteKey: null,
					feedback: (() => {}) as never,
					note: (() => {}) as never,
					onWhoIsThis: () => {},
					onNpcHere: () => {},
					onReveal: () => {},
					onCreateLocation: async () => true,
					onToggleNote: () => {}
				}
			})
				.body.split(t.dock.revealPlace)[0]!
				.match(/<button[^>]*>/g)!
				.at(-1)!;

		expect(dock(true)).toMatch(DISABLED);
		const kept = dock(false, true);
		expect(kept).toMatch(DISABLED);
		expect(kept).toContain(`title="${t.who.keptFromPlayers('The Gilded Rat')}"`);
		expect(kept).not.toContain('aria-pressed');
		expect(dock(false)).not.toMatch(DISABLED);
	});
});

describe('the table menu', () => {
	it('keeps the light switch a press away', () => {
		const html = render(TableMenu, {
			props: { theme: 'dark', locale: 'en', onToggleTheme: () => {} }
		}).body;

		expect(html).toContain(`aria-label="${t.menu}"`);
		expect(html).not.toContain(t.theme.toLight);
	});
});
