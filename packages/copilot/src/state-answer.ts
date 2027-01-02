/**
 * LOR-2278: an answer about the state of the world, written from the app's own lists and never
 * by a model: the model only chooses which list to read. Every sentence quoted is the stored
 * one, every count is the list's, and an empty list says what it was read from, so it is never
 * read as a promise about the canon (guardrail 7). Markdown with links into the app, which is
 * how each list carries its action.
 */
import type { Locale } from '@canonry/lang';
import {
	openFlags,
	playersKnow,
	recentChanges,
	thinEntries,
	unwrittenNames,
	waitingDecisions
} from '@canonry/tools';
import type { z } from 'zod';

export const STATE_TOOLS = [
	openFlags,
	waitingDecisions,
	unwrittenNames,
	recentChanges,
	playersKnow,
	thinEntries
] as const;

export const STATE_TOOL_NAMES: ReadonlySet<string> = new Set(STATE_TOOLS.map((tool) => tool.name));

export interface StateRead {
	tool: string;
	/** What the model asked the list for. */
	input: Record<string, unknown>;
	output: unknown;
}

type Out<T extends { outputSchema: z.ZodType }> = z.output<T['outputSchema']>;

const NAMES_SHOWN = 5;

const WORDS = {
	en: {
		flags: (n: number, more: boolean) => `**To check: ${more ? `at least ${n}` : n}**`,
		review: 'Review',
		noFlags: (entry: string | null) =>
			`Waiting to be checked${entry ? ` in ${entry}` : ''}: 0. I looked at the open questions, raised from recorded links and from the sentences of edited entries. The rest of the text was not compared.`,
		waiting: (n: number) => `**To decide: ${n}**`,
		groups: {
			flag: 'to check',
			name: 'names without an entry',
			draft: 'entries to draft',
			change: 'drafted changes'
		},
		others: (n: number) => `and ${n} more`,
		openQueue: 'Open To decide',
		openEntries: 'Open Entries',
		noWaiting: 'Nothing is waiting in To decide.',
		names: (n: number) => `**Names without an entry: ${n}**`,
		readIn: (entry: string) => `read in ${entry}`,
		createName: 'Create or dismiss',
		hasEntry: 'now has an entry',
		dismiss: 'Dismiss',
		noNames:
			'No name is waiting for an entry. I looked at the names found while reading saved entries; I did not reread every text.',
		changes: '**Latest changes**',
		what: { written: 'written', rewritten: 'rewritten', link: 'new link', work: 'chapter edited' },
		byAi: 'accepted from the Loremaster',
		noChanges: 'I looked at entries, links and chapters and found no change recorded.',
		known: (n: number) => `**Entries the players know: ${n}**`,
		unknown: (n: number) => `Not revealed to them yet: ${n}.`,
		changed: 'Changed since they last saw it:',
		openPlayers: 'Open Players',
		noKnown: (n: number) =>
			`I looked at the reveals of this world: of ${n} ${n === 1 ? 'entry' : 'entries'} that can be revealed, the players know none yet. Entries for you only and sessions are not counted.`,
		thin: (n: number, words: number) => `**Entries under ${words} words: ${n}**`,
		wordCount: (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`,
		noThin: (n: number, words: number) =>
			`I counted the words of ${n} ${n === 1 ? 'entry' : 'entries'}, sessions left out: none is under ${words}.`
	},
	it: {
		flags: (n: number, more: boolean) => `**Da controllare: ${more ? `almeno ${n}` : n}**`,
		review: 'Rivedi',
		noFlags: (entry: string | null) =>
			`Da controllare in attesa${entry ? ` in ${entry}` : ''}: 0. Ho guardato le domande aperte, che nascono dai legami registrati e dalle frasi delle voci modificate. Il resto del testo non è stato confrontato.`,
		waiting: (n: number) => `**Da decidere: ${n}**`,
		groups: {
			flag: 'da controllare',
			name: 'nomi senza voce',
			draft: 'voci da scrivere',
			change: 'modifiche pronte'
		},
		others: (n: number) => (n === 1 ? 'e un’altra' : `e altre ${n}`),
		openQueue: 'Apri Da decidere',
		openEntries: 'Apri Voci',
		noWaiting: 'In Da decidere non aspetta nulla.',
		names: (n: number) => `**Nomi senza voce: ${n}**`,
		readIn: (entry: string) => `nel testo di ${entry}`,
		createName: 'Crea o scarta',
		hasEntry: 'ha già una voce',
		dismiss: 'Scarta',
		noNames:
			'Nessun nome aspetta una voce. Ho guardato i nomi trovati leggendo le voci salvate; non ho riletto tutti i testi.',
		changes: '**Ultime modifiche**',
		what: {
			written: 'voce nuova',
			rewritten: 'voce modificata',
			link: 'nuovo legame',
			work: 'capitolo modificato'
		},
		byAi: 'proposta del Loremaster accettata',
		noChanges: 'Ho guardato voci, legami e capitoli: non è registrata nessuna modifica.',
		known: (n: number) => `**Voci che i giocatori conoscono: ${n}**`,
		unknown: (n: number) => `Non ancora rivelate: ${n}.`,
		changed: 'Cambiate da quando le hanno viste:',
		openPlayers: 'Apri Giocatori',
		noKnown: (n: number) =>
			`Ho guardato le rivelazioni di questo mondo: delle ${n} voci che si possono rivelare, i giocatori non ne conoscono ancora nessuna. Non conto le voci solo tue e le sessioni.`,
		thin: (n: number, words: number) => `**Voci sotto le ${words} parole: ${n}**`,
		wordCount: (n: number) => (n === 1 ? '1 parola' : `${n} parole`),
		noThin: (n: number, words: number) =>
			`Ho contato le parole di ${n} voci, sessioni escluse: nessuna è sotto le ${words}.`
	}
} satisfies Record<Locale, unknown>;

/** Words alone of the Markdown links and pictures in `text`: only the app's own links, which
 * the server writes, are ever drawn as links. */
export const unlinked = (text: string): string =>
	text.replace(/!?\[([^[\]\n]*)\]\([^)\n]*\)/g, '$1');

/** `base` is the world's own address, `/w/<slug>`. */
export function renderStateAnswer(
	locale: Locale,
	base: string,
	reads: readonly StateRead[]
): string {
	const t = WORDS[locale];
	const date = new Intl.DateTimeFormat(locale, {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	});
	const link = (label: string, path: string) => `[${label}](${base}${path})`;
	const entryLink = (name: string, slug: string) => link(name, `/e/${slug}`);

	const render = ({ tool, input, output }: StateRead): string => {
		if (tool === openFlags.name) {
			const { flags, hasMore } = output as Out<typeof openFlags>;
			const about = typeof input.entry === 'string' ? input.entry : null;
			const queue = link(t.openQueue, '/proposals');
			if (flags.length === 0) return `${t.noFlags(about)}\n\n${queue}`;
			return [
				t.flags(flags.length, hasMore),
				...flags.map((flag) =>
					[
						...flag.statements.map(
							({ entry, statement }) =>
								`- ${entry ? `${entryLink(entry.name, entry.slug)}: ` : ''}“${unlinked(statement)}”`
						),
						// An audit's own words are a model's, and can name an entry as it was called
						// when the question was raised: the sentences speak for themselves.
						`${flag.source === 'rules' ? `${flag.reason} ` : ''}${link(t.review, `/proposals?item=${flag.id}`)}`
					].join('\n')
				)
			].join('\n\n');
		}
		if (tool === waitingDecisions.name) {
			const { total, counts, items } = output as Out<typeof waitingDecisions>;
			if (total === 0) return `${t.noWaiting}\n\n${link(t.openQueue, '/proposals')}`;
			const groups = (['flag', 'name', 'draft', 'change'] as const)
				.filter((group) => counts[group] > 0)
				.map((group) => {
					const named = [
						...new Set(
							items
								.filter((item) => item.group === group)
								.flatMap((item) => item.about ?? item.from ?? [])
						)
					];
					const shown = named.slice(0, NAMES_SHOWN).join(', ');
					const rest = counts[group] - Math.min(named.length, NAMES_SHOWN);
					const names = shown && rest > 0 ? `${shown} ${t.others(rest)}` : shown;
					return `- ${counts[group]} ${t.groups[group]}${names ? `: ${names}` : ''}`;
				});
			return `${t.waiting(total)}\n${groups.join('\n')}\n\n${link(t.openQueue, '/proposals')}`;
		}
		if (tool === unwrittenNames.name) {
			const { total, names } = output as Out<typeof unwrittenNames>;
			if (names.length === 0) return `${t.noNames}\n\n${link(t.openQueue, '/proposals')}`;
			const more = total > names.length ? `\n${t.others(total - names.length)}` : '';
			return `${t.names(total)}\n${names
				.map(
					({ id, name, readIn, hasEntry }) =>
						`- ${name}${readIn ? `, ${t.readIn(readIn)}` : ''}${hasEntry ? `, ${t.hasEntry}` : ''}: ${link(hasEntry ? t.dismiss : t.createName, `/proposals?item=${id}`)}`
				)
				.join('\n')}${more}`;
		}
		if (tool === recentChanges.name) {
			const { changes } = output as Out<typeof recentChanges>;
			if (changes.length === 0) return `${t.noChanges}\n\n${link(t.openEntries, '/entries')}`;
			return `${t.changes}\n${changes
				.map((change) => {
					const name = change.slug ? entryLink(change.name, change.slug) : change.name;
					const subject =
						change.what === 'link'
							? `${name} ${change.label} ${change.other}`
							: change.what === 'work'
								? `${name}, ${change.other}`
								: name;
					const by = change.byAi ? `, ${t.byAi}` : '';
					return `- ${date.format(new Date(change.at))}: ${subject} (${t.what[change.what]}${by})`;
				})
				.join('\n')}`;
		}
		if (tool === playersKnow.name) {
			const { knownCount, known, unknownCount, changedSince } = output as Out<typeof playersKnow>;
			const open = link(t.openPlayers, '/players');
			if (knownCount === 0) return `${t.noKnown(unknownCount)}\n\n${open}`;
			const list = (entries: typeof known) =>
				entries.map((entry) => `- ${entryLink(entry.name, entry.slug)}`).join('\n');
			const more = knownCount > known.length ? `\n${t.others(knownCount - known.length)}` : '';
			const changed = changedSince.length > 0 ? `\n\n${t.changed}\n${list(changedSince)}` : '';
			return `${t.known(knownCount)}\n${list(known)}${more}\n\n${t.unknown(unknownCount)}${changed}\n\n${open}`;
		}
		const { checked, threshold, total, entries } = output as Out<typeof thinEntries>;
		if (total === 0) return `${t.noThin(checked, threshold)}\n\n${link(t.openEntries, '/entries')}`;
		const more = total > entries.length ? `\n${t.others(total - entries.length)}` : '';
		return `${t.thin(total, threshold)}\n${entries
			.map((entry) => `- ${entryLink(entry.name, entry.slug)}: ${t.wordCount(entry.words)}`)
			.join('\n')}${more}`;
	};

	return reads.map(render).join('\n\n');
}
