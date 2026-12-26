import { describe, expect, it } from 'vitest';
import { resolveMatch, type MatchCandidate, type MatchSubject } from './matching.js';

const context = (type: string) => ({ type, summary: null, sourceSentence: null });

function sighting(name: string, extra: Partial<MatchSubject> = {}, type = 'character') {
	const aliases = extra.statedAliases ?? [];
	return { name, aliases, context: context(type), ...extra };
}

function card(name: string, extra: Partial<MatchCandidate> = {}): MatchCandidate {
	return { id: name, name, aliases: [], pending: true, ...extra };
}

/** The decision with a scorer that finds nothing alike, so only the names speak. */
const decide = (subject: MatchSubject, candidates: MatchCandidate[]) =>
	resolveMatch({
		subject,
		exactSourceRefMatch: null,
		candidates,
		similarity: () => 0.1,
		thresholds: { matchAbove: 0.75, newBelow: 0.6 }
	});

const folded = (id: string) => ({ outcome: 'identity', candidateId: id, via: 'same' });
const asked = (...ids: string[]) => ({ outcome: 'ask', candidateIds: ids, similarity: null });

describe('one thing under two names (LOR-2002)', () => {
	it.each([
		['The Ashen Ledger', 'Ashen Ledger'],
		['La Cassaforte della Casa', 'Cassaforte della Casa'],
		["L'Anello di Vetro", 'Anello di Vetro'],
		['Captain Aldric Vane', 'Aldric Vane'],
		['Il capitano Aldric Vane', 'Aldric Vane']
	])('folds "%s" and "%s", whichever comes first', async (a, b) => {
		expect(await decide(sighting(a), [card(b)])).toEqual(folded(b));
		expect(await decide(sighting(b), [card(a)])).toEqual(folded(a));
	});

	it('folds a proper name one card gives as another name of the other, both ways round', async () => {
		const english = 'The Lantern Quarter';
		const italian = 'Quartiere della Lanterna';
		expect(
			await decide(sighting(italian, {}, 'place'), [card(english, { aliases: [italian] })])
		).toEqual(folded(english));
		expect(
			await decide(sighting(english, { statedAliases: [italian] }, 'place'), [card(italian)])
		).toEqual(folded(italian));
	});

	it('only asks about an alias that is no proper name', async () => {
		expect(
			await decide(sighting('the Watch', {}, 'faction'), [
				card('The Valdoria Watch', { aliases: ['the watch'] })
			])
		).toEqual(asked('The Valdoria Watch'));
		expect(
			await decide(sighting('Il vecchio Contabile'), [
				card('Ezio Conti', { aliases: ['il vecchio Contabile'] })
			])
		).toEqual(asked('Ezio Conti'));
	});

	it('only asks about an alias of an entry already in the world (SPEC 6.4)', async () => {
		const entry = card('The Lantern Quarter', {
			pending: false,
			aliases: ['Quartiere della Lanterna']
		});
		expect(await decide(sighting('Quartiere della Lanterna', {}, 'place'), [entry])).toEqual(
			asked('The Lantern Quarter')
		);
	});

	it.each([
		['Aldric', 'Aldric Vane'],
		['Vane', 'Aldric Vane'],
		['Captain Vane', 'Aldric Vane'],
		['Sennah', 'Mother Sennah']
	])('asks whether "%s" is "%s"', async (short, full) => {
		expect(await decide(sighting(short), [card(full)])).toEqual(asked(full));
		expect(await decide(sighting(full), [card(short)])).toEqual(asked(short));
	});

	it('leaves two people of one family two, and names both for a bare surname', async () => {
		expect(await decide(sighting('Mira Vane'), [card('Aldric Vane')])).toEqual({ outcome: 'new' });
		expect(await decide(sighting('Lady Vane'), [card('Lord Vane')])).toEqual({ outcome: 'new' });
		expect(await decide(sighting('Vane'), [card('Aldric Vane'), card('Mira Vane')])).toEqual(
			asked('Aldric Vane', 'Mira Vane')
		);
	});

	it('does not fold two titles of one name, nor names a parsed export keeps as two files', async () => {
		expect(await decide(sighting('Prince Aldric Vane'), [card('King Aldric Vane')])).toEqual({
			outcome: 'new'
		});
		expect(
			await decide(sighting('Ashen Ledger', { distinct: true }), [card('The Ashen Ledger')])
		).toEqual({ outcome: 'new' });
	});

	it('reads no title before a place, and no article before a surname', async () => {
		expect(await decide(sighting('Queen Mary Bridge', {}, 'place'), [card('Mary Bridge')])).toEqual(
			{ outcome: 'new' }
		);
		expect(await decide(sighting('Una Vane'), [card('Vane')])).toEqual(asked('Vane'));
		expect(await decide(sighting('An Li'), [card('Li')])).toEqual(asked('Li'));
	});

	it.each(['The Captain', 'Il Vecchio'])(
		'only asks about "%s", a capitalised word after an article being no proper name',
		async (epithet) => {
			expect(
				await decide(sighting(epithet), [card('Aldric Vane', { aliases: [epithet] })])
			).toEqual(asked('Aldric Vane'));
		}
	);

	it('takes no proof from an alias only hidden passages state (LOR-1988)', async () => {
		const italian = 'Quartiere della Lanterna';
		expect(
			await decide(sighting(italian, {}, 'place'), [
				card('The Lantern Quarter', { aliases: [italian], statedAliases: [] })
			])
		).toEqual(asked('The Lantern Quarter'));
	});

	it('does not read a shorter place name as a short form', async () => {
		expect(await decide(sighting('Valdoria', {}, 'place'), [card('Valdoria Reach')])).toEqual({
			outcome: 'new'
		});
	});

	it('never folds numbered names', async () => {
		expect(
			await decide(sighting('Session 2', { statedAliases: ['Session 1'] }, 'session'), [
				card('Session 1', { aliases: ['Session 2'] })
			])
		).toEqual({ outcome: 'new' });
	});

	it('never folds a card for the GM alone into an open one, nor the other way (LOR-1988)', async () => {
		expect(
			await decide(sighting('Ashen Ledger', { gmOnly: true }), [card('The Ashen Ledger')])
		).toEqual(asked('The Ashen Ledger'));
		expect(
			await decide(sighting('Ashen Ledger'), [card('The Ashen Ledger', { gmOnly: true })])
		).toEqual(asked('The Ashen Ledger'));
	});

	it('asks when two cards qualify', async () => {
		expect(
			await decide(sighting('Ashen Ledger'), [card('The Ashen Ledger'), card('An Ashen Ledger')])
		).toEqual(asked('The Ashen Ledger', 'An Ashen Ledger'));
	});
});
