/** What a row of the field says, and what a thing done reads as, in the GM's language. */
import type { Component } from 'svelte';
import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
import BookOpenIcon from '@lucide/svelte/icons/book-open';
import BookmarkIcon from '@lucide/svelte/icons/bookmark';
import ClockIcon from '@lucide/svelte/icons/clock';
import DicesIcon from '@lucide/svelte/icons/dices';
import EyeIcon from '@lucide/svelte/icons/eye';
import EyeOffIcon from '@lucide/svelte/icons/eye-off';
import FlagIcon from '@lucide/svelte/icons/flag';
import HelpIcon from '@lucide/svelte/icons/circle-question-mark';
import ListOrderedIcon from '@lucide/svelte/icons/list-ordered';
import LogOutIcon from '@lucide/svelte/icons/log-out';
import MapPinIcon from '@lucide/svelte/icons/map-pin';
import MicIcon from '@lucide/svelte/icons/mic';
import PauseIcon from '@lucide/svelte/icons/pause';
import PenIcon from '@lucide/svelte/icons/pen-line';
import PlayIcon from '@lucide/svelte/icons/play';
import SearchIcon from '@lucide/svelte/icons/search';
import SparklesIcon from '@lucide/svelte/icons/sparkles';
import UndoIcon from '@lucide/svelte/icons/undo-2';
import UserPlusIcon from '@lucide/svelte/icons/user-plus';
import VolumeIcon from '@lucide/svelte/icons/volume-2';
import VolumeXIcon from '@lucide/svelte/icons/volume-x';
import { asks, type Intent } from '#lib/command/desk.ts';
import { diceText, roll, rollTable } from '#lib/desk/dice.ts';
import type { Action, Deed } from '#lib/desk/evening.ts';
import type { IndexedEntry, WorldIndex } from '#lib/desk/world.ts';
import type { Messages } from '#lib/i18n/messages.ts';

export interface Words {
	index: WorldIndex;
	t: Messages['desk'];
	safe: boolean;
	/** Who acts after the current one, for "next". */
	nextTurn: string;
	/** What "undo" takes back, as a line. */
	undoable: string;
}

export interface RowView {
	title: string;
	detail: string;
	/** What Enter does there. */
	does: string;
	/** The chip beside the field while this is the row. */
	verb: string | null;
	icon: Component;
	/** An entry to preview beside the list. */
	entryId: string | null;
	asks: boolean;
}

export function nameOf(words: Pick<Words, 'index' | 'safe'>, id: string | null): string {
	const entry = id ? words.index.byId.get(id) : undefined;
	if (!entry) return '';
	return words.safe ? (entry.playersName ?? '') : entry.name;
}

/** One line of an entry, as the screen may show it. */
export function lineOf(entry: IndexedEntry, safe: boolean): string {
	if (safe) return (entry.playersText ?? '').split('\n').find((line) => line.trim()) ?? '';
	return entry.onlyYou ? '' : entry.line;
}

export function rowView(intent: Intent, words: Words): RowView {
	const { t } = words;
	const f = t.field;
	const v = f.verbs;
	const d = f.does;
	const name = (id: string | null) => nameOf(words, id);
	const view = (
		icon: Component,
		verb: string | null,
		title: string,
		detail: string,
		does: string,
		entryId: string | null = null
	): RowView => ({ icon, verb, title, detail, does, entryId, asks: asks(intent) });

	switch (intent.kind) {
		case 'open': {
			const entry = words.index.byId.get(intent.id)!;
			const alias = intent.by === 'name' && intent.said && !words.safe ? ` · ${intent.said}` : '';
			const detail =
				intent.look === 'players'
					? (entry.playersText ?? t.peek.notKnown)
					: intent.by === 'text' && !words.safe
						? intent.said
						: lineOf(entry, words.safe);
			return view(SearchIcon, null, name(entry.id) + alias, detail, d.open, entry.id);
		}
		case 'rule':
			return view(
				BookOpenIcon,
				v.rule,
				words.safe ? intent.title : intent.answer || intent.title,
				intent.title,
				d.open
			);
		case 'table':
			return view(
				DicesIcon,
				v.table,
				intent.table.title,
				f.tableRows(intent.table.rows.length),
				d.roll
			);
		case 'note':
			return view(
				PenIcon,
				v.note,
				intent.text,
				intent.aboutId ? f.noteOn(name(intent.aboutId)) : f.noteEvening,
				d.save,
				intent.aboutId
			);
		case 'go':
			return view(
				MapPinIcon,
				v.go,
				name(intent.placeId),
				lineOf(words.index.byId.get(intent.placeId)!, words.safe),
				d.go,
				intent.placeId
			);
		case 'here':
			return view(
				intent.present ? UserPlusIcon : LogOutIcon,
				intent.present ? v.enter : v.leave,
				name(intent.id),
				intent.present ? lineOf(words.index.byId.get(intent.id)!, words.safe) : f.leavesScene,
				intent.present ? d.enter : d.leave,
				intent.id
			);
		case 'gone':
			return view(LogOutIcon, v.leave, intent.name, f.leavesScene, d.leave);
		case 'reveal':
			return view(
				EyeIcon,
				v.reveal,
				intent.sentence ?? name(intent.id),
				intent.sentence ? name(intent.id) : f.readBy,
				d.ask,
				intent.id
			);
		case 'hide':
			return view(EyeOffIcon, v.hide, name(intent.id), f.staysHidden, d.hide, intent.id);
		case 'name':
			return view(
				UserPlusIcon,
				v.name,
				intent.name,
				intent.about ? f.nameOf(intent.about) : f.nameHere,
				d.use
			);
		case 'person':
			return view(
				UserPlusIcon,
				v.person,
				[intent.name, intent.role].filter(Boolean).join(', '),
				f.freePerson,
				d.enter
			);
		case 'ask':
			return view(SparklesIcon, v.ask, f.ask, intent.question, v.ask);
		case 'lorePerson':
			return view(SparklesIcon, v.person, f.lorePerson, f.lorePersonDetail(intent.role), d.ask);
		case 'newPlace':
			return view(MapPinIcon, v.go, f.newPlace(intent.name), '', d.confirm);
		case 'turns':
			return view(
				ListOrderedIcon,
				v.turns,
				intent.order.map((one) => `${one.name} ${one.score}`).join(', '),
				f.turnsSet,
				d.set
			);
		case 'turnsOpen':
			return view(ListOrderedIcon, v.turns, f.turnsOpen, '', d.set);
		case 'next':
			return view(ArrowRightIcon, v.turns, f.nextTurn(words.nextTurn), '', d.forward);
		case 'turnsEnd':
			return view(ListOrderedIcon, v.turns, f.endTurns, '', d.confirm);
		case 'roll':
			return view(
				DicesIcon,
				v.dice,
				[
					diceText(intent.dice),
					intent.advantage === 'none' ? '' : f[intent.advantage],
					intent.label
				]
					.filter(Boolean)
					.join(' '),
				f.roll,
				d.roll
			);
		case 'sound':
			return view(VolumeIcon, v.sound, f.soundOf(name(intent.placeId)), '', d.play);
		case 'soundCreate':
			return view(VolumeIcon, v.sound, f.soundNew(name(intent.placeId)), '', d.ask);
		case 'hush':
			return view(VolumeXIcon, v.sound, f.hush, f.hushDetail, d.stop);
		case 'volume':
			return view(VolumeIcon, v.sound, intent.step > 0 ? f.louder : f.quieter, '', d.set);
		case 'time':
			return view(ClockIcon, v.time, intent.words, f.inWorld, d.set);
		case 'mark':
			return view(BookmarkIcon, v.mark, intent.label || f.markMoment, f.markDetail, d.mark);
		case 'record':
			return view(MicIcon, v.record, f.record, '', d.ask);
		case 'pause':
			return view(PauseIcon, v.pause, f.pauseRecording, '', d.confirm);
		case 'resume':
			return view(PlayIcon, v.resume, f.resumeRecording, '', d.confirm);
		case 'cover':
			return intent.on
				? view(EyeOffIcon, v.cover, f.cover, f.coverDetail, d.cover)
				: view(EyeIcon, v.cover, f.uncover, f.coverDetail, d.ask);
		case 'undo':
			return view(
				UndoIcon,
				v.undo,
				words.undoable ? f.undoThing(words.undoable) : f.nothingToUndo,
				'',
				d.undo
			);
		case 'close':
			return view(FlagIcon, v.close, f.close, f.closeDetail, d.ask);
		case 'help':
			return view(HelpIcon, null, f.help, '', d.show);
		case 'hidden':
			return view(EyeOffIcon, v.reveal, f.hiddenHere, '', d.show);
		case 'who':
			return view(UserPlusIcon, null, f.whoHere, '', d.show);
		case 'lastTime':
			return view(ClockIcon, null, f.lastTime, '', d.show);
		case 'none': {
			const n = t.none;
			const text =
				intent.why === 'noSentence'
					? n.noSentence
					: intent.why === 'noNames'
						? n.noNames
						: intent.why === 'noTurns'
							? n.noTurns
							: intent.why === 'known'
								? n.known(intent.text)
								: intent.why === 'onlyYou'
									? n.onlyYou(intent.text)
									: intent.why === 'noPlace'
										? n.noPlace(intent.text)
										: n.nobody(intent.text);
			// A covered screen looks only among what the players know, and says so.
			return view(SearchIcon, null, text, words.safe ? n.covered : '', '');
		}
	}
}

/** What was done, as the line under the room and the evening's log say it. */
export function logLine(action: Action | Deed, words: Words, made?: string): string {
	const t = words.t.log;
	const name = (id: string | null) => nameOf(words, id);
	switch (action.kind) {
		case 'start':
			return t.start;
		case 'place':
			return action.placeId ? t.place(name(action.placeId)) : t.nowhere;
		case 'here':
			return action.present ? t.enters(name(action.entityId)) : t.leaves(name(action.entityId));
		case 'note':
			if (words.safe) return t.note;
			return action.aboutId ? t.noteOn(name(action.aboutId)) : t.note;
		case 'mark':
			return action.label && !words.safe ? t.mark(action.label) : t.marked;
		case 'reveal':
			return t.reveal(action.sentence ? words.t.prepare.sentenceOf(action.name) : action.name);
		case 'hide':
			return t.hide(name(action.entityId));
		case 'made':
			return t.made(action.name);
		case 'gone':
			return t.leaves(action.name);
		case 'name':
			return t.name(action.name);
		case 'turns':
			return t.turns;
		case 'next':
			return made ? t.turnOf(made) : t.turns;
		case 'turnsEnd':
			return t.turnsEnd;
		case 'roll': {
			const { kept, dropped, natural } = readRoll(action);
			const dice = kept.join(' + ');
			const label = action.advantage
				? `${action.label} ${words.t.field[action.advantage]}`
				: action.label;
			// One die with nothing added says nothing the total has not.
			const said = t.roll(
				label,
				action.total,
				dropped.length
					? words.t.dice.dropped(dice, dropped.join(' + '))
					: kept.length > 1 || action.total !== kept[0]
						? dice
						: ''
			);
			return natural ? `${said} · ${words.t.dice.natural(natural)}` : said;
		}
		case 'time':
			return t.time(action.words);
		case 'sound':
			return action.placeId ? t.sound(name(action.placeId)) : t.hush;
		case 'close':
			return t.close;
		case 'reopen':
			return t.reopen;
		case 'stopped':
		case 'nextDate':
		case 'keepNote':
		case 'keepMade':
		case 'end':
		case 'undo':
			return '';
	}
}

/** A roll as it is told: the dice that made the total, the hand advantage left out, what was
 * added to them, and a d20 that fell on its best or worst face by itself. */
export function readRoll({ rolls, total, sides, advantage }: Extract<Deed, { kind: 'roll' }>) {
	const sum = (hand: number[]) => hand.reduce((all, one) => all + one, 0);
	let kept = rolls;
	let dropped: number[] = [];
	if (advantage) {
		const first = rolls.slice(0, rolls.length / 2);
		const second = rolls.slice(rolls.length / 2);
		const better =
			advantage === 'advantage' ? sum(first) >= sum(second) : sum(first) <= sum(second);
		[kept, dropped] = better ? [first, second] : [second, first];
	}
	const natural =
		sides === 20 && kept.length === 1 && (kept[0] === 20 || kept[0] === 1) ? kept[0] : null;
	return { kept, dropped, plus: total - sum(kept), natural };
}

/** The roll of a row: dice thrown, or a table's row drawn. */
export function thrown(
	intent: Extract<Intent, { kind: 'roll' | 'table' }>
): Extract<Deed, { kind: 'roll' }> {
	if (intent.kind === 'table') {
		const drawn = rollTable(intent.table);
		return {
			kind: 'roll',
			label: `${intent.table.title}: ${drawn.text}`.slice(0, 200),
			total: drawn.face,
			rolls: [drawn.face],
			table: true
		};
	}
	const rolled = roll(intent.dice, intent.advantage);
	return {
		kind: 'roll',
		label: intent.label || diceText(intent.dice),
		total: rolled.total,
		rolls: rolled.rolls,
		sides: intent.dice.sides,
		...(intent.advantage === 'none' ? {} : { advantage: intent.advantage })
	};
}
