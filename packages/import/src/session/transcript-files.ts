/**
 * LOR-1267: a transcript somebody else's tool wrote: WebVTT and SubRip (Meet, Zoom, Teams, Whisper
 * tools), a Word export, or plain text. Who spoke is kept where the file says it. A file with no
 * times gets approximate ones, at a speaking pace, so that marks still fall somewhere.
 */
import type { TranscriptLine } from '@canonry/db/schema';
import { openUploadReader } from '../reader-process.js';

/** A speaking pace, for a transcript with no times. */
export const WORDS_PER_SECOND = 2.5;

// Every pattern here runs over somebody's file on the web process's one thread: each is anchored
// or bounded, and no two neighbours take the same characters (`transcript-hostile.test.ts`).
const CLOCK = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/.source;

/** The milliseconds of a clock's four groups. */
function milliseconds([hours, minutes, seconds, fraction]: readonly (
	string | undefined
)[]): number {
	return (
		(Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 +
		Number((fraction ?? '').padEnd(3, '0'))
	);
}

const CUE = new RegExp(`^\\s*${CLOCK}\\s*-->\\s*${CLOCK}`);
const MARKUP = /<[^<>]*>/g;
const NAME_LENGTH = 60;

/** "Marco: words" as its two parts, or null. */
function speakerOf(text: string): [voice: string, said: string] | null {
	const colon = text.indexOf(':');
	if (colon < 1 || colon > NAME_LENGTH + 10 || !/\s/.test(text.charAt(colon + 1))) return null;
	const voice = text.slice(0, colon).trim();
	if (!voice || voice.length > NAME_LENGTH || voice.includes('[') || voice.includes(']')) {
		return null;
	}
	return [voice, text.slice(colon + 1).trim()];
}

/** The voice a WebVTT `<v Name>` tag opens a cue with, or ''. */
function taggedVoice(text: string): string {
	if (!text.startsWith('<v')) return '';
	const end = text.indexOf('>');
	const name = end === -1 ? null : /\s/.exec(text.slice(0, end));
	return name ? text.slice(name.index, end).trim().slice(0, NAME_LENGTH) : '';
}

function parseCues(text: string): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	for (const block of text.split(/\n{2,}/)) {
		const rows = block.split('\n');
		const at = rows.findIndex((row) => CUE.test(row));
		if (at === -1) continue;
		const cue = CUE.exec(rows[at]!)!;
		const start = milliseconds(cue.slice(1, 5));
		const end = milliseconds(cue.slice(5, 9));
		let spoken = rows
			.slice(at + 1)
			.join(' ')
			.trim();
		let voice = taggedVoice(spoken);
		spoken = spoken.replace(MARKUP, '').trim();
		if (!voice) {
			const said = speakerOf(spoken);
			if (said) [voice, spoken] = said;
		}
		if (!spoken) continue;
		const last = lines.at(-1);
		if (last && last.voice === voice && start - last.endMs < 1500 && last.text.length < 300) {
			last.text += ` ${spoken}`;
			last.endMs = end;
		} else {
			lines.push({ startMs: start, endMs: end, voice, text: spoken });
		}
	}
	return lines;
}

/** A time alone, in brackets or not: the end of "Marco   0:03", as Word exports of a call write
 * their speakers. */
const ALONE = new RegExp(`^\\(?${CLOCK}\\)?$`);
const STAMPED = new RegExp(`^\\[?\\(?${CLOCK}\\)?\\]?`);

/** The speaker and time of a line that holds nothing else, or null. */
function headerOf(row: string): [voice: string, startMs: number] | null {
	let at = row.length - 1;
	while (at >= 0 && !/\s/.test(row.charAt(at))) at--;
	const time = ALONE.exec(row.slice(at + 1));
	const voice = row.slice(0, at + 1).trim();
	if (!time || !voice || voice.length > NAME_LENGTH) return null;
	return [voice, milliseconds(time.slice(1, 5))];
}

function parsePlain(text: string): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	let voice = '';
	let pace = 0;
	let stamp: number | null = null;
	for (const row of text.split('\n')) {
		let spoken = row.trim();
		if (!spoken) continue;
		const header = headerOf(spoken);
		if (header) {
			[voice, stamp] = header;
			continue;
		}
		const stamped = STAMPED.exec(spoken);
		if (stamped) {
			stamp = milliseconds(stamped.slice(1, 5));
			spoken = spoken.slice(stamped[0].length).trim();
			if (spoken.startsWith('-') || spoken.startsWith('–')) spoken = spoken.slice(1).trim();
			if (!spoken) continue;
		}
		const said = speakerOf(spoken);
		if (said) [voice, spoken] = said;
		if (!spoken) continue;
		const length = Math.round((spoken.split(/\s+/).length / WORDS_PER_SECOND) * 1000);
		const startMs = stamp ?? pace;
		lines.push({ startMs, endMs: startMs + length, voice, text: spoken });
		pace = startMs + length;
		stamp = null;
	}
	return lines;
}

/** The lines of a transcript file's text, by its name's extension. */
export function parseTranscript(text: string, fileName: string): TranscriptLine[] {
	const normal = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
	return /\.(vtt|srt)$/i.test(fileName) || /^WEBVTT/.test(normal)
		? parseCues(normal)
		: parsePlain(normal);
}

/** The lines of an uploaded transcript's bytes. A Word file is read in the upload reader's own
 * process, like every other upload. */
export async function readTranscriptFile(
	bytes: Uint8Array,
	fileName: string
): Promise<TranscriptLine[]> {
	if (!/\.docx$/i.test(fileName)) {
		return parseTranscript(new TextDecoder().decode(bytes), fileName);
	}
	const reader = await openUploadReader(bytes, fileName, { job: true });
	try {
		const texts: string[] = [];
		for (const entry of await reader.list('')) {
			if (entry.kind !== 'file') continue;
			const read = await reader.read(entry.path);
			if (read.truncated) throw new Error('The transcript is longer than a session can be.');
			texts.push(read.content);
		}
		return parseTranscript(texts.join('\n'), 'transcript.txt');
	} finally {
		reader.close();
	}
}
