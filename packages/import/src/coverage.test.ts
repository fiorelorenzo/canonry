import { describe, expect, it } from 'vitest';
import {
	carriedBy,
	isCarried,
	leftPassages,
	passagesOf,
	saidByNoCard,
	worthAsking
} from './coverage.js';
import {
	ENGLISH_NAMED,
	ENGLISH_PAGE,
	ITALIAN_NAMED,
	ITALIAN_PAGE,
	type Named
} from './dense-pages.fixtures.js';

const cards = (named: Named[]) => named.map(({ name, said }) => `${name}: ${said}`);
const listed = (texts: string[], named: Named[]) =>
	named.filter(({ name }) => texts.some((text) => text.includes(name))).map(({ name }) => name);

const PAGES = [
	{ label: 'Italian', path: 'a/b.htm', page: ITALIAN_PAGE, named: ITALIAN_NAMED },
	{ label: 'English', path: 'notes/saltmarch.md', page: ENGLISH_PAGE, named: ENGLISH_NAMED }
];

describe.each(PAGES)('a dense $label page (LOR-2093)', ({ path, page, named }) => {
	const passages = passagesOf(path, page)!;

	it('leaves nothing out, and asks nothing, once its cards say every thing it names', () => {
		const carried = carriedBy(cards(named));

		expect(leftPassages(passages, carried).map((passage) => passage.text)).toEqual([]);
		expect(worthAsking(passages, carried)).toBe(false);
	});

	it('asks for the rest after a reading that stopped a third of the way, naming each thing', () => {
		const read = Math.ceil(named.length / 3);
		const carried = carriedBy(cards(named.slice(0, read)));
		const left = leftPassages(passages, carried).map((passage) => passage.text);

		expect(worthAsking(passages, carried)).toBe(true);
		expect(listed(left, named.slice(read))).toEqual(named.slice(read).map(({ name }) => name));
		expect(listed(left, named.slice(0, read))).toEqual([]);
	});

	it('takes no heading, date, navigation or table header for a passage', () => {
		const texts = passages.map((passage) => passage.text);

		for (const boilerplate of [
			'Persone',
			'Taccuino di Vallombra',
			'lunedì 4 marzo 2024',
			'10:32',
			'Luogo | Descrizione',
			'Torna all’indice',
			'Saltmarch notes',
			'Place | What it is',
			'Index',
			'tags: [session, prep]'
		]) {
			expect(texts.filter((text) => text.includes(boilerplate))).toEqual([]);
		}
	});

	it('points each passage back at its own words in the file', () => {
		for (const passage of passages) {
			const source = page.slice(passage.start, passage.end);
			expect(source).toContain(passage.text.split(' ')[0]);
		}
	});
});

describe('what counts as left out (LOR-2093)', () => {
	it('joins a sentence a plain file wraps over two lines', () => {
		const passages = passagesOf('scan.pdf', 'The keeper of the north gate is\nold Wendel Straw.')!;

		expect(passages.map((passage) => passage.text)).toEqual([
			'The keeper of the north gate is old Wendel Straw.'
		]);
	});

	const NOTE =
		'A band of thieves works the roads around Greyhollow. Their leader is Ysra Vane, who is really the duchess.';

	it('lists the second sentence of a two-sentence note that no card says', () => {
		const passages = passagesOf('note.md', NOTE)!;
		const carried = carriedBy(['Band of thieves', 'They work the roads around Greyhollow.']);

		expect(leftPassages(passages, carried).map((passage) => passage.text)).toEqual([
			'Their leader is Ysra Vane, who is really the duchess.'
		]);
		expect(worthAsking(passages, carried)).toBe(true);
	});

	it.each([
		'Ysra is really the duchess.',
		'Their leader, Ysra, is a duchess.',
		'Ombretta è la duchessa.',
		'Thieves are cursed.'
	])('asks about and lists "%s" after a sentence that is on a card', (second) => {
		const passages = passagesOf(
			'note.md',
			`A band of thieves works the roads around Greyhollow. ${second}`
		)!;
		const carried = carriedBy(['Band of thieves', 'They work the roads around Greyhollow.']);

		expect(leftPassages(passages, carried).map((passage) => passage.text)).toEqual([second]);
		expect(worthAsking(passages, carried)).toBe(true);
	});

	it.each([
		['a page read about half way', ENGLISH_PAGE, ENGLISH_NAMED, 8],
		['a page read to just past half', ENGLISH_PAGE, ENGLISH_NAMED, 9],
		['an Italian page read to two thirds', ITALIAN_PAGE, ITALIAN_NAMED, 20]
	])('asks about %s, whose unread names run to its end', (_, page, named, read) => {
		const passages = passagesOf('a/b.md', page)!;

		expect(worthAsking(passages, carriedBy(cards(named.slice(0, read))))).toBe(true);
	});

	it.each([
		['Nello Bruma vende mappe false ai forestieri.', 'bruma'],
		['La Chiatta è ormeggiata sotto il ponte vecchio.', 'chiatta'],
		['L’Alveare compra segreti e rivende debiti.', 'alveare'],
		['The Reeve collects a toll from every barge.', 'reeve']
	])('lists a thing of a long page whose name opens with a common word: %s', (missing, name) => {
		const others = ['Dina', 'Rocco', 'Agata', 'Berta', 'Corvo', 'Fosca', 'Gino', 'Elio', 'Aldo'];
		const said = others.map((other) => `${other}, keeper of the lamp beside the harbour stairs.`);
		const passages = passagesOf('harbour.md', [...said, missing].map((l) => `- ${l}`).join('\n'))!;

		expect(passages.at(-1)!.names).toContain(name);
		expect(leftPassages(passages, carriedBy(said)).map(({ text }) => text)).toEqual([missing]);
	});

	it('asks nothing of a short list whose labels no card repeats', () => {
		const said = [
			'a ferryman asks the party to find his missing daughter.',
			'the daughter runs the smugglers herself.',
			'a silver ring and free passage on the river.'
		];
		const labels = ['The Hook', 'La Svolta', 'The Last Reward'];
		const page = said.map((text, at) => `- ${labels[at]}: ${text}`).join('\n');
		const passages = passagesOf('hook.md', page)!;

		expect(passages.flatMap(({ names }) => names)).toEqual([]);
		expect(worthAsking(passages, carriedBy(said))).toBe(false);
	});

	it('takes the first word of a plain sentence for nobody', () => {
		const [passage] = passagesOf('a.md', 'Nobody has opened the lower sluice since spring.')!;

		expect(passage!.names).toEqual([]);
	});

	it('does not ask for a third of the names scattered over a page', () => {
		const names = 'Aldo Bruna Carlo Dina Elio Fosca Gino Ilda Lapo Mira'.split(' ');
		const passages = passagesOf(
			'ferry.md',
			names.map((name) => `The ferry landing is watched by ${name} at dusk.`).join(' ')
		)!;
		const without = (...unsaid: string[]) =>
			carriedBy([
				`The ferry landing is watched at dusk by ${names.filter((n) => !unsaid.includes(n))}.`
			]);

		expect(worthAsking(passages, without('Aldo', 'Carlo', 'Elio', 'Gino'))).toBe(false);
		// The same four, the last the page has, but not five passages of them.
		expect(worthAsking(passages, without('Gino', 'Ilda', 'Lapo', 'Mira'))).toBe(false);
	});

	it('wants five passages with a name to say a reading stopped short', () => {
		// Three of seven names unsaid, each of the three passages that name anything with one.
		const page = [
			'The ferry is paid for by Aldo and by Bruna and by Elio.',
			'The mill is kept by Carlo and by Fosca.',
			'The ledger is signed by Dario and by Gino.',
			...Array.from({ length: 6 }, () => 'The rain has not stopped for nine days.')
		].join(' ');
		const carried = carriedBy([
			'Aldo, Bruna, Carlo, Dario: the ferry is paid for, the mill kept, the ledger signed.',
			'The rain has not stopped for nine days.'
		]);

		expect(worthAsking(passagesOf('a.md', page)!, carried)).toBe(false);
	});

	it('looks passages up in many cards as it would one card at a time', () => {
		// Four letters, so that no two of them share a stem, and no two passages a word.
		const word = (at: number) =>
			`${'bdfgklmprt'[at % 10]}${'aeiou'[Math.floor(at / 10) % 5]}` +
			`${'bdfgklmprt'[Math.floor(at / 50) % 10]}${'aeiou'[Math.floor(at / 500) % 5]}`;
		const sentence = (seed: number, length: number) =>
			Array.from({ length }, (_, at) => word(seed * 13 + at)).join(' ');
		const name = (at: number) => (at % 2 ? 'Ysra' : 'Wendel');
		const length = (at: number) => 2 + (at % 11);
		const passages = passagesOf(
			'a.md',
			Array.from({ length: 60 }, (_, at) => `The ${sentence(at, length(at))} of ${name(at)}.`).join(
				'\n'
			)
		)!;
		// Past one block of 32 cards, and past two. Each retells a passage, some of them short of
		// its words and some naming somebody else.
		const texts = Array.from({ length: 70 }, (_, at) => {
			const of = at % 60;
			const told = Math.ceil(length(of) * (at % 5 ? 1 : 0.2));
			return `${sentence(of, told)} ${at % 3 ? name(of) : 'nobody'}`;
		});
		const cards = texts.map((text) => carriedBy([text]));
		const oneByOne = passages.filter((p) => !cards.some((card) => isCarried(p, card)));

		expect(oneByOne.length).toBeGreaterThan(0);
		expect(oneByOne.length).toBeLessThan(passages.length);
		expect(saidByNoCard(passages, texts)).toEqual(oneByOne);
	});

	it('keeps the name in a link whose label holds brackets', () => {
		const [passage] = passagesOf('a.md', 'She met [[Ombra|Lady [Vane]]] at the old mill.')!;

		expect(passage!.text).toBe('She met Lady [Vane] at the old mill.');
		expect(passage!.names).toContain('lady');
	});

	it('asks about a longer page once half its names are on no card, and not before', () => {
		const names = 'Aldo Bruna Carlo Dina Elio Fosca Gino Ilda Lapo Mira'.split(' ');
		const passages = passagesOf(
			'ferry.md',
			names.map((name) => `The ferry landing is watched by ${name} at dusk.`).join(' ')
		)!;
		const known = (count: number) =>
			carriedBy([`The ferry landing is watched at dusk by ${names.slice(0, count).join(', ')}.`]);

		expect(worthAsking(passages, known(6))).toBe(false);
		expect(worthAsking(passages, known(5))).toBe(true);
	});

	it('asks nothing of a short note whose every sentence is said', () => {
		const passages = passagesOf('note.md', NOTE)!;
		const carried = carriedBy([
			'Band of thieves. They work the roads around Greyhollow.',
			'Ysra Vane. Leader of the thieves, really the duchess.'
		]);

		expect(worthAsking(passages, carried)).toBe(false);
		expect(leftPassages(passages, carried)).toEqual([]);
	});

	it('asks about a short note whose names are proposed and half its sentences are not', () => {
		const passages = passagesOf(
			'note.md',
			'Ysra Vane leads the thieves of Greyhollow. Ysra Vane hides the ledger under the mill floor.'
		)!;
		const carried = carriedBy(['Ysra Vane leads the thieves of Greyhollow.']);

		expect(worthAsking(passages, carried)).toBe(true);
	});

	it.each([
		[
			'a script with no capitals',
			'村の古い水車は去年の春に燃えてしまった。\n村長はそのことを誰にも話していない。'
		],
		[
			'German, which writes every noun with one',
			'Der Müller und seine Frau sind nicht mehr in dem Dorf. Die Mühle ist mit dem Haus ' +
				'verbrannt, und niemand weiß, wer das Feuer gelegt hat.'
		]
	])('does not check a page in %s', (_, page) => {
		expect(passagesOf('note.md', page)).toBeNull();
	});

	it('does not ask again about plain prose retold in other words', () => {
		const prose = [
			'The rain has not stopped for nine days and the lower fields are under water.',
			'The farmers carry their seed up to the chapel loft every evening.',
			'Nobody trusts the old sluice gate since the hinge cracked in the frost.',
			'The miller says the wheel will turn again once the level drops.',
			'Children are kept away from the bank after dusk.',
			'The priest rings the bell whenever the water reaches the third step.',
			'Two carts of hay rotted in the barn last week.',
			'Travellers are sent round by the hill road, which takes a whole day longer.',
			'The reeve has asked the neighbouring valley for boats.'
		].join(' ');
		const passages = passagesOf('flood.md', prose)!;
		const carried = carriedBy([
			'The flood: nine days of rain left the lower fields under water, so farmers move seed to ' +
				'the chapel loft. The sluice gate hinge cracked, the mill wheel waits, and travellers ' +
				'take the hill road.'
		]);

		expect(passages.length).toBe(9);
		expect(worthAsking(passages, carried)).toBe(false);
		expect(leftPassages(passages, carried)).toEqual([]);
	});

	it('takes a quoted passage as said when its card retells it in few of its words', () => {
		const text = 'The iron door opens only when the bell tolls three times at midnight.';
		const [passage] = passagesOf('door.md', text)!;
		const retold = ['The door answers to the midnight ringing.'];

		expect(isCarried(passage!, carriedBy(retold))).toBe(false);
		expect(isCarried(passage!, carriedBy(retold, [{ start: 0, end: text.length }]))).toBe(true);
	});

	it('takes no dice, numbers or shouted rules for names', () => {
		const passages = passagesOf(
			'fight.md',
			'- Perception DC 12, then 2d6 Necrotic damage on a failed Save.\n' +
				'- The guards raise the alarm if anybody rolls a STEALTH check.'
		)!;

		expect(passages.flatMap((passage) => passage.names)).toEqual([]);
	});
});
