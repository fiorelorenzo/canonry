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
import { browsed } from './browse.ts';
import { listStep } from './keys.ts';
import { CLOSE, strength } from './match.ts';
import { remember, type Memory } from './memory.ts';
import type { PlaceCommand } from './world-commands.ts';

export interface Line {
	key: string;
	kind: ChoiceKind | 'rules';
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
}

export interface FieldInput {
	text: string;
	universeSlug: string | null;
	universes: UniverseSummary[];
	locale: Locale;
	/** On the table screen: its own pages, and what only the GM sees marked. */
	onTable: boolean;
	/** A question can be sent: a world, the Loremaster writing, online. */
	canAsk: boolean;
	/** The list is on screen, so the world's names are wanted. */
	shown: boolean;
	/** What can be run here: the app's places, or a dashboard's own actions. */
	commands: readonly PlaceCommand[];
	/** With nothing typed, offer recent entries and the commands marked for it. */
	browse: boolean;
}

/** One per tab, as long as it lives. */
const memory: Memory = new Map();

const RULES_SEARCH_PAUSE = 150;
/** Names that take longer than this are given up on: the field goes on without them. */
const NAMES_WAIT = 4000;

export class Field {
	#input: () => FieldInput;
	#names = $state.raw<{ world: string; entries: EntryLink[] } | null>(null);
	#rules = $state.raw<{ text: string; pages: { id: string; title: string }[] } | null>(null);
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
			const { shown, universeSlug, text } = this.#input();
			const words = text.trim();
			if (!shown || !universeSlug || words.length < 2) return;
			const timer = setTimeout(
				() => void this.#searchRules(universeSlug, words),
				RULES_SEARCH_PAUSE
			);
			return () => clearTimeout(timer);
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

	async #searchRules(world: string, text: string) {
		const response = await fetch(`/w/${world}/palette-search?q=${encodeURIComponent(text)}`).catch(
			() => null
		);
		if (!response?.ok) return;
		const { rules } = (await response.json()) as { rules: { id: string; title: string }[] };
		this.#rules = { text, pages: rules };
	}

	#chosen = $derived.by((): Chosen & { lines: Line[] } => {
		const { text, universeSlug, universes, locale, onTable, canAsk, commands, browse } =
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
				words: command.group === 'go' ? t.go(command.label) : command.label,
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

		// Rules pages are found by their words and arrive late: they come last, so that no line
		// moves under the pointer and Enter never goes to one of them by itself.
		const pages = universeSlug && this.#rules?.text === words ? this.#rules.pages : [];
		lines.push(
			...pages.map((page): Line => ({
				key: `rules:${page.id}`,
				kind: 'rules',
				words: t.open(page.title),
				href: resolve(
					onTable ? tableRulesPath(universeSlug!, page.id) : `w/${universeSlug}/rules/${page.id}`
				),
				onlyYou: onTable
			}))
		);

		return { ...chosen, lines };
	});

	/** The names of this world are read, or given up on: what is typed can be told apart. */
	get ready(): boolean {
		const { universeSlug } = this.#input();
		return !universeSlug || this.#names?.world === universeSlug;
	}

	/** Resolves once they are. */
	settled(): Promise<void> {
		return this.#reading;
	}

	/** None before the names are read, so no line changes under the GM's hand. */
	get lines(): Line[] {
		return this.ready ? this.#chosen.lines : [];
	}

	/** The line Enter does; none with nothing typed until the GM moves to one. */
	get selected(): Line | null {
		const { lines } = this;
		if (this.#moved !== null) {
			const moved = lines.find((line) => line.key === this.#moved);
			if (moved) return moved;
		}
		const { rows, selected } = this.#chosen;
		const row = rows[selected];
		if (!row) return null;
		const key = row.kind === 'open' || row.kind === 'command' ? `${row.kind}:${row.id}` : row.kind;
		return lines.find((line) => line.key === key) ?? null;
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
		if (meant && line.kind !== 'rules') remember(memory, shape, line.kind, meant.kind);
	}
}
