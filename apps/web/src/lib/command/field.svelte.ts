/**
 * The one field's lines for what is typed in it, wherever it is drawn: the foot of a page or
 * the Ask page. The choosing is `choose.ts`; this gives it the world's names and commands,
 * words the lines and keeps the GM's moves.
 */
import type { Component } from 'svelte';
import { resolve } from '$app/paths';
import { aliasLabel } from '#lib/aliasLabel.ts';
import type { EntryLink } from '#lib/components/copilot/entry-links.svelte.ts';
import type { UniverseSummary } from '#lib/components/shell/types.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { tableEntryPath, tableRulesPath } from '#lib/table-view.ts';
import { choose, type ChoiceKind, type Chosen } from './choose.ts';
import { Answers } from './answers.ts';
import { arrange } from './arrange.ts';
import { browsed } from './browse.ts';
import { listStep } from './keys.ts';
import { CLOSE, strength } from './match.ts';
import { remember, type Memory } from './memory.ts';
import type { PlaceCommand } from './world-commands.ts';

export interface Line {
	key: string;
	/** `text`: an entry or a rules page found by what it says. */
	kind: ChoiceKind | 'text';
	/** What Enter does there, in words. */
	words: string;
	/** `null` for what goes nowhere: asking, or a command that only does something. */
	href: string | null;
	run?: (() => void) | undefined;
	icon?: Component;
	entryKind?: string;
	/** Another name the entry goes by, when that is what was typed. */
	alias?: string;
	onlyYou?: boolean;
	/** The sentence that says the words, on a line found in the text. */
	sentence?: string;
	/** The text says the words from a word's start, not only inside one. */
	starts?: boolean;
}

/** What the text of the world says of the words, as the server answers. */
type Found = { sentence: string; starts: boolean } & (
	{ slug: string; name: string; kind: string } | { id: string; title: string }
);

export interface FieldInput {
	text: string;
	universeSlug: string | null;
	universes: UniverseSummary[];
	locale: Locale;
	/** On the table screen: its own pages, and what only the GM sees marked. */
	onTable: boolean;
	/** A question can be sent: a world, the Loremaster writing, online. */
	canAsk: boolean;
	/** The world's writing is off, where he would otherwise be asked. */
	off: boolean;
	/** The list is on screen, so the world's names are wanted. */
	shown: boolean;
	/** What can be run here: the app's places, or a dashboard's own actions. */
	commands: readonly PlaceCommand[];
	/** With nothing typed, offer recent entries and the commands marked for it. */
	browse: boolean;
}

/** One per tab, as long as it lives. */
const memory: Memory = new Map();

const TEXT_SEARCH_PAUSE = 150;
/** Shorter than this, a word is in nearly every text. */
const TEXT_FROM = 3;
/** Names that take longer than this are given up on: the field goes on without them. */
const NAMES_WAIT = 4000;

export class Field {
	#input: () => FieldInput;
	#names = $state.raw<{ world: string; entries: EntryLink[] } | null>(null);
	#answers = new Answers<Found>();
	/** Counts the answers kept, which is what draws them. */
	#answered = $state(0);
	#searching: Promise<void> = Promise.resolve();
	/** The line the GM moved to, for the words as they are now. */
	#moved = $state.raw<string | null>(null);
	#reading: Promise<void> = Promise.resolve();
	#text = $derived.by(() => this.#input().text);
	// Apart, so that a keystroke does not read the names again.
	#shown = $derived.by(() => this.#input().shown);
	#world = $derived.by(() => this.#input().universeSlug);

	constructor(input: () => FieldInput) {
		this.#input = input;

		// Read again each time the field is opened, so an entry just made is there.
		$effect(() => {
			const world = this.#world;
			if (this.#shown && world) this.#reading = this.#readNames(world);
		});

		// A choice by arrow or pointer holds for the words it was made on.
		$effect(() => {
			void this.#text;
			this.#moved = null;
		});

		$effect(() => {
			const { shown, universeSlug, text, onTable } = this.#input();
			const words = text.trim();
			if (!shown || !universeSlug || words.length < TEXT_FROM) return;
			let done = () => {};
			this.#searching = new Promise((resolve) => (done = resolve));
			const timer = setTimeout(
				() => void this.#search(universeSlug, words, onTable).then(done),
				TEXT_SEARCH_PAUSE
			);
			return () => {
				clearTimeout(timer);
				done();
			};
		});
	}

	async #readNames(world: string) {
		const response = await fetch(`/w/${world}/ask/names`, {
			signal: AbortSignal.timeout(NAMES_WAIT)
		}).catch(() => null);
		const entries = response?.ok
			? ((await response.json().catch(() => null)) as EntryLink[] | null)
			: null;
		if (entries) this.#names = { world, entries };
		// Unread, offline say: the page that makes an entry still refuses a name in use.
		else if (this.#names?.world !== world) this.#names = { world, entries: [] };
	}

	/** At the table only the rules pages' titles: a sentence could be one the players must not
	 * read on that screen. */
	async #search(world: string, text: string, onTable: boolean) {
		const ticket = this.#answers.ask({ world, onTable, text });
		const response = await fetch(
			`/w/${world}/palette-search?${onTable ? '' : 'text&'}q=${encodeURIComponent(text)}`,
			{ signal: AbortSignal.timeout(NAMES_WAIT) }
		).catch(() => null);
		const body = response?.ok
			? ((await response.json().catch(() => null)) as {
					found?: Found[];
					rules?: { id: string; title: string }[];
				} | null)
			: null;
		const hits =
			body?.found ?? body?.rules?.map((page) => ({ ...page, sentence: '', starts: false })) ?? [];
		if (this.#answers.keep(ticket, hits)) this.#answered += 1;
	}

	#chosen = $derived.by((): Chosen & { lines: Line[]; line: Line | null; searched: boolean } => {
		const { text, universeSlug, universes, locale, onTable, canAsk, off, commands, browse } =
			this.#input();
		const t = messages(locale).shell.command;
		const words = text.trim();
		const names = universeSlug && this.#names?.world === universeSlug ? this.#names.entries : null;
		const entries = universeSlug
			? (names ?? []).map((entry) => ({
					id: entry.slug,
					name: entry.name,
					aliases: entry.aliases.map((alias) => alias.text)
				}))
			: universes.map((universe) => ({ id: universe.slug, name: universe.name, aliases: [] }));
		const chosen = choose({
			text,
			entries,
			commands,
			create: universeSlug !== null,
			ask: canAsk,
			off,
			memory
		});

		const opened = (id: string): Line => {
			const key = `open:${id}`;
			if (!universeSlug) {
				const universe = universes.find((candidate) => candidate.slug === id)!;
				return { key, kind: 'open', words: t.open(universe.name), href: resolve(`w/${id}`) };
			}
			const entry = names!.find((candidate) => candidate.slug === id)!;
			const onlyYou = onTable && entry.onlyYou;
			const byName = strength(words, entry.name);
			const alias =
				byName === null || byName > CLOSE
					? entry.aliases.find((other) => strength(words, other.text) !== null)
					: undefined;
			return {
				key,
				kind: 'open',
				words: t.open(entry.name),
				href: resolve(onTable ? tableEntryPath(universeSlug, id) : `w/${universeSlug}/e/${id}`),
				entryKind: entry.kind,
				// A name only the GM knows must not show on the screen the table reads.
				alias: alias && !onlyYou ? aliasLabel(alias) : undefined,
				onlyYou
			};
		};

		const ran = (id: string): Line => {
			const command = commands.find((candidate) => candidate.id === id)!;
			return {
				key: `command:${id}`,
				kind: 'command',
				words: command.group === 'go' ? t.open(command.label) : command.label,
				href: command.href ?? null,
				run: command.run,
				icon: command.icon
			};
		};

		const lines: Line[] = chosen.rows.map((row) => {
			switch (row.kind) {
				case 'open':
					return opened(row.id);
				case 'command':
					return ran(row.id);
				case 'create':
					return {
						key: 'create',
						kind: 'create',
						words: t.create(words),
						href: `${resolve(`w/${universeSlug!}/entries/new`)}?name=${encodeURIComponent(words)}`
					};
				case 'ask':
					return { key: 'ask', kind: 'ask', words: t.ask, href: null };
				case 'off':
					return {
						key: 'off',
						kind: 'off',
						words: `${t.off.title}. ${t.off.action}`,
						href: resolve(`w/${universeSlug!}/settings`)
					};
			}
		});

		// With nothing typed an account page offers its worlds and all its commands.
		if (!words && browse) {
			if (universeSlug) {
				const offered = browsed({
					entries: (names ?? []).map((entry) => ({ id: entry.slug, updatedAt: entry.updatedAt })),
					commands,
					onTable
				});
				lines.push(...offered.entries.map(opened), ...offered.commands.map(ran));
			} else {
				lines.push(
					...universes.map((universe) => opened(universe.slug)),
					...commands.map((command) => ran(command.id))
				);
			}
		}

		void this.#answered;
		const answer = universeSlug
			? this.#answers.get({ world: universeSlug, onTable, text: words })
			: null;
		const searched = !universeSlug || words.length < TEXT_FROM || answer !== null;
		const hits = answer ?? [];
		const found = hits.flatMap((hit): Line[] => {
			if ('slug' in hit) {
				// Named already, by its name.
				if (lines.some((line) => line.key === `open:${hit.slug}`)) return [];
				return [
					{
						key: `text:${hit.slug}`,
						kind: 'text',
						words: t.open(hit.name),
						href: resolve(`w/${universeSlug!}/e/${hit.slug}`),
						entryKind: hit.kind,
						sentence: hit.sentence,
						starts: hit.starts
					}
				];
			}
			return [
				{
					key: `text:${hit.id}`,
					kind: 'text',
					words: t.open(hit.title),
					href: resolve(
						onTable ? tableRulesPath(universeSlug!, hit.id) : `w/${universeSlug}/rules/${hit.id}`
					),
					sentence: hit.sentence,
					starts: hit.starts,
					onlyYou: onTable
				}
			];
		});

		const row = chosen.rows[chosen.selected];
		const key =
			row && (row.kind === 'open' || row.kind === 'command') ? `${row.kind}:${row.id}` : row?.kind;
		const arranged = arrange({
			lines,
			selected: lines.find((line) => line.key === key) ?? null,
			found,
			searched
		});
		return { ...chosen, lines: arranged.lines, line: arranged.selected, searched };
	});

	/** The names are read, or given up on. */
	get #named(): boolean {
		const { universeSlug } = this.#input();
		return !universeSlug || this.#names?.world === universeSlug;
	}

	/** What Enter would do is known: the names are read, and where it would create, the text has
	 * answered too. */
	get ready(): boolean {
		const { rows, selected, searched } = this.#chosen;
		return this.#named && (searched || rows[selected]?.kind !== 'create');
	}

	/** Resolves once they are. */
	async settled(): Promise<void> {
		await this.#reading;
		await this.#searching;
	}

	/** None before the names are read, so no line changes under the GM's hand. */
	get lines(): Line[] {
		return this.#named ? this.#chosen.lines : [];
	}

	/** The line Enter does; none with nothing typed until the GM moves to one. */
	get selected(): Line | null {
		const { lines } = this;
		if (this.#moved !== null) {
			const moved = lines.find((line) => line.key === this.#moved);
			if (moved) return moved;
		}
		return this.#named ? this.#chosen.line : null;
	}

	select(line: Line) {
		this.#moved = line.key;
	}

	/** The arrows move the line Enter does. `true` when the key was one of those. */
	keydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): boolean {
		const { lines } = this;
		if (lines.length === 0) return false;
		const area = event.currentTarget;
		const style = getComputedStyle(area);
		const inner =
			area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
		const step = listStep(event, {
			value: area.value,
			selectionStart: area.selectionStart,
			selectionEnd: area.selectionEnd,
			wrapped: area.value.includes('\n') || inner > parseFloat(style.lineHeight) * 1.5
		});
		if (step === 0) return false;
		event.preventDefault();
		const at = lines.findIndex((line) => line.key === this.selected?.key);
		const next = at === -1 ? (step === 1 ? 0 : lines.length - 1) : at + step;
		this.select(lines[(next + lines.length) % lines.length]);
		return true;
	}

	/** To be told of every line run, for what the GM keeps choosing. */
	ran(line: Line) {
		const { shape, rows, suggested } = this.#chosen;
		this.#moved = null;
		const meant = rows[suggested];
		if (meant && meant.kind !== 'off' && line.kind !== 'text' && line.kind !== 'off') {
			remember(memory, shape, line.kind, meant.kind);
		}
	}
}
