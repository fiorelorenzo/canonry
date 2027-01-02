/**
 * LOR-2283: what each phrase typed at the desk does, in Italian and English. A bare word only
 * finds, a command is a sentence, moves toward privacy run at once and moves toward exposure or
 * spending ask.
 */
import { describe, expect, it } from 'vitest';
import { indexWorld, type DeskEntry, type DeskWorld } from '#lib/desk/world.ts';
import { diceText } from '#lib/desk/dice.ts';
import { asks, parseDesk, type DeskScene, type Intent } from './desk.ts';

const entry = (
	id: string,
	name: string,
	kind: string,
	body: string,
	more: Partial<DeskEntry> = {}
): DeskEntry => ({
	id,
	slug: id,
	name,
	aliases: [],
	kind,
	type: kind,
	onlyYou: false,
	body,
	coverId: null,
	players: 'none',
	playersName: null,
	playersText: null,
	ordinal: null,
	...more
});

const known = (text: string): Partial<DeskEntry> => ({ players: 'whole', playersText: text });

const world: DeskWorld = {
	entries: [
		entry(
			'sennah',
			'Madre Sennah',
			'character',
			"Tiene il Ratto Dorato, l'ostessa del quartiere. Versa da bere a chi ha freddo.\n\nSotto il bancone tiene i nomi di chi deve al Registro.\n\n:::secret\nFu chirurga nell'Inverno Sabbia.\n:::"
		),
		entry(
			'aldric',
			'Aldric Vane',
			'character',
			"Ex capitano della Guardia. Nel posto d'angolo, le spalle al muro. È stato lui a strappare la pagina.",
			{
				aliases: ['Il Capitano'],
				players: 'part',
				playersName: 'Aldric Vane',
				playersText: 'Ex capitano della Guardia.'
			}
		),
		entry(
			'corvin',
			'Corvin Ashe',
			'character',
			'Agente del Registro di Cenere: tiene i debiti di mezzo quartiere.'
		),
		entry(
			'iselde',
			'Iselde Wrenn',
			'character',
			'Magistrata del porto. Nominò Aldric, poi lo congedò.',
			{
				...known('Magistrata del porto. Nominò Aldric, poi lo congedò.'),
				playersName: 'Iselde Wrenn'
			}
		),
		entry('bruna', 'Bruna Sale', 'character', 'La notaia.', { onlyYou: true }),
		entry(
			'ratto',
			'Ratto Dorato',
			'place',
			"Locanda nel Quartiere della Lanterna. C'è una botola dietro le botti che porta al canale.",
			{
				players: 'part',
				playersName: 'Ratto Dorato',
				playersText: 'Locanda nel Quartiere della Lanterna.'
			}
		),
		entry('corte', 'Corte del porto', 'place', 'Dove la magistrata riceve.'),
		entry(
			'molo',
			'Molo di Cairnmouth',
			'place',
			'Le barche restano legate.',
			known('Le barche restano legate.')
		),
		entry(
			'quartiere',
			'Quartiere della Lanterna',
			'place',
			'Vicoli stretti.',
			known('Vicoli stretti.')
		),
		entry('registro', 'Registro di Cenere', 'faction', 'Compra i debiti degli altri.'),
		entry(
			'libro',
			'Registro dei contrabbandieri',
			'item',
			'Tre nomi e una data.',
			known('Tre nomi e una data.')
		),
		entry('ordine', 'Ordine del Silenzio', 'faction', 'Monaci che non parlano.')
	],
	ties: [
		{
			from: 'sennah',
			to: 'ratto',
			label: 'gestisce',
			inverse: 'gestita da',
			secret: false,
			mark: null
		},
		{
			from: 'aldric',
			to: 'ratto',
			label: 'frequenta',
			inverse: 'frequentata da',
			secret: false,
			mark: null
		},
		{
			from: 'ratto',
			to: 'quartiere',
			label: 'si trova in',
			inverse: 'contiene',
			secret: false,
			mark: null
		},
		{
			from: 'iselde',
			to: 'corte',
			label: 'presiede',
			inverse: 'presieduta da',
			secret: false,
			mark: null
		}
	],
	rules: [
		{
			id: 'casa',
			title: 'Regole della casa',
			body: "# Lotta\nProva contrapposta di Atletica. Chi perde è trattenuto.\n# Riposo breve\nUn'ora."
		},
		{
			id: 'listino',
			title: 'Listino',
			body: "| Oggetto | Prezzo |\n|---|---|\n| Corda, 15 metri | 1 moneta d'argento |\n| Lanterna | 7 monete di rame |"
		},
		{
			id: 'tabelle',
			title: 'Tabelle',
			body: '## Incontri\n| d6 | Incontro |\n|---|---|\n| 1-3 | Due guardie |\n| 4-6 | Un mercante |\n\n## Nomi nani\n- Durgan Pietrabassa\n- Helka Ferrobianco\n\n## Nomi di taverne\n- Il Gallo Annegato\n- La Terza Candela'
		}
	],
	sounds: [
		{ placeId: 'ratto', packId: 'p1', layers: 3 },
		{ placeId: 'molo', packId: 'p2', layers: 3 }
	]
};

const index = indexWorld(world);

const scene: DeskScene = {
	placeId: 'ratto',
	previousPlaceId: 'molo',
	present: ['sennah', 'aldric'],
	made: ['Bram Ostler'],
	turns: false,
	recording: 'on',
	safe: false,
	ai: true,
	seed: 0
};

/** The first row as a short line. */
function said(intent: Intent | undefined): string {
	if (!intent) return '';
	switch (intent.kind) {
		case 'open':
			return `open:${intent.id}${intent.look ? `/${intent.look}` : ''}`;
		case 'rule':
			return `rule:${intent.answer || intent.title}`;
		case 'table':
			return `table:${intent.table.title}`;
		case 'note':
			return `note:${intent.aboutId ?? '-'}:${intent.text}`;
		case 'go':
			return `go:${intent.placeId}`;
		case 'here':
			return `here:${intent.id}:${intent.present ? '+' : '-'}`;
		case 'gone':
			return `gone:${intent.name}`;
		case 'reveal':
			return `reveal:${intent.id}${intent.sentence ? `:${intent.sentence}` : ''}`;
		case 'hide':
			return `hide:${intent.id}`;
		case 'name':
			return `name:${intent.name}`;
		case 'person':
			return `person:${intent.role || intent.name}`;
		case 'lorePerson':
			return `lorePerson:${intent.role}`;
		case 'newPlace':
			return `newPlace:${intent.name}`;
		case 'turns':
			return `turns:${intent.order.map((one) => `${one.name}=${one.score}`).join(',')}`;
		case 'roll':
			return `roll:${diceText(intent.dice)}${intent.advantage === 'none' ? '' : `/${intent.advantage}`}${intent.label ? `:${intent.label}` : ''}`;
		case 'sound':
		case 'soundCreate':
			return `${intent.kind}:${intent.placeId}`;
		case 'volume':
			return `volume:${intent.step}`;
		case 'time':
			return `time:${intent.words}`;
		case 'mark':
			return `mark:${intent.label}`;
		case 'cover':
			return `cover:${intent.on ? 'on' : 'off'}`;
		case 'none':
			return `none:${intent.why}`;
		default:
			return intent.kind;
	}
}

const first = (text: string, over: Partial<DeskScene> = {}) =>
	said(parseDesk(index, text, { ...scene, ...over })[0]);

const PHRASES: [string, string, Partial<DeskScene>?][] = [
	// A bare word only finds: names, other names, roles, places, text, rules.
	['senn', 'open:sennah'],
	['sennah', 'open:sennah'],
	['madre sennah', 'open:sennah'],
	['aldrc', 'open:aldric'],
	['il capitano', 'open:aldric'],
	['Iselde', 'open:iselde'],
	["l'ostessa", 'open:sennah'],
	['ostessa', 'open:sennah'],
	['magistrata', 'open:iselde'],
	['ratto', 'open:ratto'],
	['molo', 'open:molo'],
	['botola', 'open:ratto'],
	['debiti', 'open:corvin'],
	['contrabbandieri', 'open:libro'],
	['lotta', 'rule:Prova contrapposta di Atletica. Chi perde è trattenuto.'],
	['corda', "rule:Corda, 15 metri: 1 moneta d'argento"],
	['bruna', 'open:bruna'],
	['chi era il tipo col registro', 'open:registro'],
	['chi è aldric', 'open:aldric'],
	['chi e aldric?', 'open:aldric'],
	['who is Iselde', 'open:iselde'],
	["dov'è aldric", 'open:aldric/place'],
	['dove è Corvin?', 'open:corvin/place'],
	['where is sennah', 'open:sennah/place'],
	['cosa sanno di aldric', 'open:aldric/players'],
	['sanno di corvin?', 'open:corvin/players'],
	['what do they know about Iselde', 'open:iselde/players'],
	// Notes: toward privacy, at once.
	['nota Sennah ha esitato', 'note:sennah:Sennah ha esitato'],
	['nota sennah ha esitato', 'note:sennah:Sennah ha esitato'],
	['nota pagano in argento', 'note:-:Pagano in argento'],
	['nota: pagano in argento', 'note:-:Pagano in argento'],
	['n pagano in argento', 'note:-:Pagano in argento'],
	['note Aldric lied about the page', 'note:aldric:Aldric lied about the page'],
	['prendi nota che Corvin mente', 'note:corvin:Corvin mente'],
	['appunto il registro è bruciato', 'note:registro:Il registro è bruciato'],
	['registra nota che Sennah trema', 'note:sennah:Sennah trema'],
	['sennah: deve soldi al registro', 'note:sennah:Deve soldi al registro'],
	['Aldric ha pagato il conto di tutti', 'note:aldric:Aldric ha pagato il conto di tutti'],
	['Kaia ha rubato la chiave', 'note:-:Kaia ha rubato la chiave'],
	['Aldric never paid the tab', 'note:aldric:Aldric never paid the tab'],
	['promessa riportare il registro', 'note:registro:Promessa: riportare il registro'],
	['question who paid the bill', 'note:-:Question: who paid the bill'],
	// Going somewhere.
	['andiamo al molo', 'go:molo'],
	['Andiamo a Corte del porto', 'go:corte'],
	['siamo al molo', 'go:molo'],
	['andiamo alla corte', 'go:corte'],
	['vai quartiere della lanterna', 'go:quartiere'],
	['entrano nel molo', 'go:molo'],
	['torniamo al molo di cairnmouth', 'go:molo'],
	['andiano al molo', 'go:molo'],
	['go to the molo', 'go:molo'],
	['we go to corte', 'go:corte'],
	["we're at the molo", 'go:molo'],
	['head to corte del porto', 'go:corte'],
	['enter the quartiere', 'go:quartiere'],
	['andiamo', 'go:molo'],
	['andiamo a Zanzibar', 'none:noPlace'],
	['andiamo a', 'go:molo'],
	// Who is in the room.
	['+ corvin', 'here:corvin:+'],
	['+corvin', 'here:corvin:+'],
	['arriva iselde', 'here:iselde:+'],
	['entra Corvin Ashe', 'here:corvin:+'],
	['add corvin', 'here:corvin:+'],
	['here comes Iselde', 'here:iselde:+'],
	['arriva Tibalt', 'person:Tibalt'],
	['aldric se ne va', 'here:aldric:-'],
	['sennah esce', 'here:sennah:-'],
	['Aldric leaves', 'here:aldric:-'],
	['- aldric', 'here:aldric:-'],
	['via Aldric', 'here:aldric:-'],
	['bram se ne va', 'gone:Bram Ostler'],
	['corvin se ne va', 'none:nobody'],
	// Revealing asks.
	['rivela sennah', 'reveal:sennah'],
	['rivela Aldric Vane', 'reveal:aldric'],
	['svela corvin', 'reveal:corvin'],
	['reveal the Ratto Dorato', 'reveal:ratto'],
	['rivvela sennah', 'reveal:sennah'],
	['rivela', 'reveal:sennah'],
	['rivela che Aldric ha strappato la pagina', 'reveal:aldric:È stato lui a strappare la pagina.'],
	['rivela la botola', "reveal:ratto:C'è una botola dietro le botti che porta al canale."],
	['rivela iselde', 'none:known'],
	['rivela bruna', 'none:onlyYou'],
	['rivela che i draghi esistono', 'none:noSentence'],
	// Hiding is toward privacy.
	['nascondi aldric', 'hide:aldric'],
	['hide the molo', 'hide:molo'],
	['nascondi corvin', 'none:nobody'],
	// Names and people from the world's own lists, no model.
	['nome nano', 'name:Durgan Pietrabassa'],
	['nomi taverna', 'name:Il Gallo Annegato'],
	['name nani', 'name:Durgan Pietrabassa'],
	['nome', 'name:Durgan Pietrabassa'],
	['nome elfo', 'none:noNames'],
	['png', 'person:Durgan Pietrabassa'],
	['png guardia corrotta', 'person:guardia corrotta'],
	['improvvisa un oste', 'person:oste'],
	['improvise a smuggler', 'person:smuggler'],
	['new npc ferryman', 'person:ferryman'],
	['nuovo posto cantina del sale', 'newPlace:Cantina del sale'],
	['new place salt cellar', 'newPlace:Salt cellar'],
	// Turns.
	['turni Mara 17, Iselde 12', 'turns:Mara=17,Iselde Wrenn=12'],
	['turni mara 17 iselde 12', 'turns:Mara=17,Iselde Wrenn=12'],
	['iniziativa corvin 14', 'turns:Corvin Ashe=14'],
	['initiative Kaia 18, Dorn 9', 'turns:Kaia=18,Dorn=9'],
	['turni', 'turnsOpen'],
	['iniziativa', 'turnsOpen'],
	['prossimo', 'next', { turns: true }],
	['.', 'next', { turns: true }],
	['next', 'next', { turns: true }],
	['prossimo', 'none:noTurns'],
	['fine combattimento', 'turnsEnd', { turns: true }],
	['end combat', 'turnsEnd', { turns: true }],
	// Dice and tables.
	['2d6+3', 'roll:2d6+3'],
	['d20', 'roll:d20'],
	['2d6 + 3', 'roll:2d6+3'],
	['d20 con vantaggio', 'roll:d20/advantage'],
	['d20 svantaggio', 'roll:d20/disadvantage'],
	['d20 with advantage', 'roll:d20/advantage'],
	['tira 3d8', 'roll:3d8'],
	['roll d100', 'roll:d100'],
	['2d6 monete', 'roll:2d6:monete'],
	['tira percezione +5', 'roll:d20+5:percezione'],
	['tabella incontri', 'table:Incontri'],
	['tira incontri', 'table:Incontri'],
	['roll incontri', 'table:Incontri'],
	// Sound: stopping is always one word.
	['suono', 'sound:ratto'],
	['suono molo', 'sound:molo'],
	['musica ratto', 'sound:ratto'],
	['sound molo', 'sound:molo'],
	['suono', 'sound:ratto', { placeId: 'corte' }],
	['silenzio', 'hush'],
	['Silenzio', 'hush'],
	['stop', 'hush'],
	['basta musica', 'hush'],
	['quiet', 'hush'],
	['più piano', 'volume:-1'],
	['piu forte', 'volume:1'],
	['louder', 'volume:1'],
	// Time in the world.
	['passano 3 ore', 'time:passano 3 ore'],
	['+2 ore', 'time:+2 ore'],
	['+1 giorno', 'time:+1 giorno'],
	['+3h', 'time:+3h'],
	['è notte', 'time:è notte'],
	['il giorno dopo', 'time:il giorno dopo'],
	['pass two days', 'time:pass two days'],
	["it's night", "time:it's night"],
	['dawn', 'time:dawn'],
	// Marks, recording, the screen, undo, closing, help.
	['segna', 'mark:'],
	['segna il patto', 'mark:il patto'],
	['mark the deal', 'mark:the deal'],
	['pausa', 'pause'],
	['fuori onda', 'pause'],
	['pause', 'pause'],
	['riprendi', 'resume'],
	['resume', 'resume'],
	['registra', 'record', { recording: 'off' }],
	['copri', 'cover:on'],
	['schermo sicuro', 'cover:on'],
	['scopri', 'cover:off'],
	['annulla', 'undo'],
	['undo', 'undo'],
	['chiudi la serata', 'close'],
	['chiudi', 'close'],
	['end the evening', 'close'],
	['aiuto', 'help'],
	['?', 'help'],
	// A slash opens the field: one typed with the words is not part of them.
	['/2d6+3', 'roll:2d6+3'],
	['/nota Aldric esita', 'note:aldric:Aldric esita'],
	['segreti qui', 'hidden'],
	["chi c'è qui", 'who'],
	['dove eravamo', 'lastTime'],
	// Rules and prices.
	['regola lotta', 'rule:Prova contrapposta di Atletica. Chi perde è trattenuto.'],
	['quanto costa una corda', "rule:Corda, 15 metri: 1 moneta d'argento"],
	['price lanterna', 'rule:Lanterna: 7 monete di rame'],
	// Nothing found does nothing.
	['xyzzy', 'none:nobody']
];

describe('the words at the desk', () => {
	it('holds at least 120 phrases', () => {
		expect(PHRASES.length).toBeGreaterThanOrEqual(120);
	});

	it.each(PHRASES)('%s → %s', (text, expected, over) => {
		expect(first(text, over)).toBe(expected);
	});

	it('asks before anything that exposes or spends, and only then', () => {
		const rows = (text: string, over: Partial<DeskScene> = {}) =>
			asks(parseDesk(index, text, { ...scene, ...over })[0]);
		for (const text of ['rivela sennah', 'scopri', 'chiudi la serata'])
			expect(rows(text)).toBe(true);
		expect(rows('registra', { recording: 'off' })).toBe(true);
		for (const text of ['nota ok', 'andiamo al molo', 'nascondi aldric', 'copri', 'silenzio']) {
			expect(rows(text)).toBe(false);
		}
		expect(asks({ kind: 'lorePerson', role: '' })).toBe(true);
		expect(asks({ kind: 'soundCreate', placeId: 'x' })).toBe(true);
	});

	it('shows only what the players know once the screen is covered', () => {
		expect(parseDesk(index, 'corvin', { ...scene, safe: true })[0]).toMatchObject({ kind: 'none' });
		expect(first('aldric', { safe: true })).toBe('open:aldric');
		expect(first('botola', { safe: true })).toBe('none:nobody');
	});

	it('keeps the recording words out where recording is not switched on', () => {
		expect(first('registra', { recording: 'none' })).not.toBe('record');
		expect(first('pausa', { recording: 'none' })).not.toBe('pause');
	});

	it('answers each key in under 100 ms on a world of 2000 entries', () => {
		const kinds = ['character', 'place', 'faction', 'item'];
		const big = indexWorld({
			...world,
			entries: Array.from({ length: 2000 }, (_, i) =>
				entry(
					`e${i}`,
					`Nome${i} Casato${i % 97}`,
					kinds[i % 4],
					`La voce numero ${i} vive al porto. ${'Parla poco e paga in anticipo. '.repeat(30)}`
				)
			)
		});
		const typed = [
			'n',
			'no',
			'nome1',
			'casato12',
			'porto anticipo',
			'rivela nome19',
			'nota nome7 ha esitato',
			'andiamo al nome5'
		];
		let worst = 0;
		const times: string[] = [];
		for (const text of typed) {
			// The best of three: a busy runner is not what is measured.
			const took = Math.min(
				...[1, 2, 3].map(() => {
					const start = performance.now();
					parseDesk(big, text, scene);
					return performance.now() - start;
				})
			);
			times.push(`${text}: ${took.toFixed(1)}`);
			worst = Math.max(worst, took);
		}
		console.log(`worst key: ${worst.toFixed(1)} ms; ${times.join(', ')}`);
		expect(worst).toBeLessThan(100);
	});
});

describe('names in a command', () => {
	const two = indexWorld({
		...world,
		entries: [
			...world.entries,
			entry('moro', 'Iselde Moro', 'character', 'Una mercante.'),
			entry('nextor', 'Nextor', 'character', 'Un messo.'),
			entry('vale', 'Mark Vale', 'character', 'Un messo.'),
			entry('stopford', 'Stopford', 'place', 'Un guado.')
		]
	});
	const rows = (text: string, over: Partial<DeskScene> = {}) =>
		parseDesk(two, text, { ...scene, ...over }).map(said);

	it('takes who is in the room first, then the world', () => {
		expect(rows('arriva iselde', { present: ['moro'] })[0]).toBe('here:moro:+');
		expect(rows('iniziativa iselde 12', { present: ['iselde'] })[0]).toBe('turns:Iselde Wrenn=12');
	});

	it('asks only when two fit', () => {
		expect(rows('arriva iselde')[0]).toBe('none:which');
		const turns = rows('iniziativa iselde 12');
		expect(turns[0]).toBe('none:which');
		expect(turns.slice(1).sort()).toEqual(['turns:Iselde Moro=12', 'turns:Iselde Wrenn=12']);
		expect(rows('arriva aldric')[0]).toBe('here:aldric:+');
	});

	it('never makes "Iselde" a second person beside "Iselde Wrenn"', () => {
		expect(first('arriva Iselde')).toBe('here:iselde:+');
		expect(rows('arriva Iselde').filter((row) => row.startsWith('person:'))).toEqual([]);
		expect(rows('arriva bram').filter((row) => row.startsWith('person:'))).toEqual([]);
	});

	it('puts a name that starts with a command word before the command', () => {
		expect(rows('next', { turns: true }).slice(0, 2)).toEqual(['open:nextor', 'next']);
		expect(rows('stop').slice(0, 2)).toEqual(['open:stopford', 'hush']);
		expect(rows('Mark Vale')[0]).toBe('open:vale');
	});
});
