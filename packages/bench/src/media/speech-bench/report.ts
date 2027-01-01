/** The transcription tables, from what is on disk: no call is made. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { decode, RATE, type Timeline } from './audio.js';
import { align, normalise, score, wordsInQuiet, type RefWord, type Score } from './score.js';
import { SYSTEMS, type Transcript } from './transcribe.js';
import { KNOWN_NAMES, NEW_NAMES } from './world.js';

function read<T>(file: string): T | undefined {
	return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : undefined;
}

const percent = (part: number, whole: number) =>
	whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`;

function madeReference(timeline: Timeline): RefWord[] {
	return timeline.turns.flatMap((turn) =>
		turn.text.split(/\s+/).map((text) => ({ text, speaker: turn.who, start: turn.start }))
	);
}

/** Scores of several clips as one: counts added, shares recomputed from the counts. */
function pooled(scores: (Score & { ms: number; usd: number; seconds: number })[]) {
	const add = (key: keyof Score) =>
		scores.reduce((sum, s) => sum + ((s[key] as number | null) ?? 0), 0);
	const attributed = scores.every((s) => s.speakerErrors !== null);
	return {
		wer: percent(add('errors'), add('words')),
		names: percent(add('namesRight'), add('names')),
		newNames: percent(add('newNamesRight'), add('newNames')),
		invented: String(add('namesInvented')),
		cpwer: attributed ? percent(add('speakerErrors'), add('words')) : '-',
		wrong: attributed
			? percent(
					scores.reduce((sum, s) => sum + s.wrongSpeaker! * s.words, 0),
					add('words')
				)
			: '-',
		found: attributed ? scores.map((s) => s.speakersFound).join(' / ') : '-',
		latency: `${(scores.reduce((sum, s) => sum + s.ms, 0) / scores.length / 1000).toFixed(1)} s`,
		perHour: `${((scores.reduce((sum, s) => sum + s.usd, 0) * 3600) / scores.reduce((sum, s) => sum + s.seconds, 0)).toFixed(3)}`
	};
}

function table(header: string[], rows: string[][]): string {
	return [header, header.map(() => '---'), ...rows]
		.map((row) => `| ${row.join(' | ')} |`)
		.join('\n');
}

export function report(out: string): string {
	const load = (system: string, clip: string, vocabulary: boolean) =>
		read<Transcript>(
			path.join(out, 'transcripts', system, `${clip}${vocabulary ? '.vocab' : ''}.json`)
		);
	const sections: string[] = [];

	const made = (['it', 'en'] as const).map((id) => {
		const timeline = read<Timeline>(path.join(out, id, 'timeline.json'))!;
		return { id, timeline, reference: madeReference(timeline) };
	});
	const amiReference = read<RefWord[]>(path.join(out, 'ami', 'reference.json'));

	const scored = (transcript: Transcript, reference: RefWord[], world: boolean) => ({
		...score(reference, transcript.words, world ? KNOWN_NAMES : [], world ? NEW_NAMES : []),
		ms: transcript.ms,
		usd: transcript.usd,
		seconds: transcript.seconds
	});

	for (const [title, suffix] of [
		['Made evenings, one microphone', 'room'],
		['Made evenings, one track per voice', 'tracks']
	] as const) {
		const rows: string[][] = [];
		for (const system of SYSTEMS) {
			for (const vocabulary of [false, true]) {
				const parts = made.map(({ id, timeline, reference }) => {
					if (suffix === 'room') {
						const transcript = load(system.id, `${id}-room`, vocabulary);
						if (!transcript) return undefined;
						return {
							id,
							score: scored(transcript, reference, true),
							quiet: wordsInQuiet(transcript.words, timeline.quiet)
						};
					}
					const merged = tracks(load, system.id, id, ['GM', 'P1', 'P2', 'P3', 'P4'], vocabulary);
					if (!merged) return undefined;
					return { id, score: scored(merged.transcript, reference, true), quiet: null };
				});
				const done = parts.filter((part) => part !== undefined);
				if (done.length === 0) continue;
				const all = pooled(done.map((part) => part.score));
				rows.push([
					system.id,
					vocabulary ? 'yes' : 'no',
					done
						.map((part) => `${part.id} ${percent(part.score.errors, part.score.words)}`)
						.join(', '),
					all.wer,
					all.names,
					all.newNames,
					all.invented,
					all.wrong,
					all.cpwer,
					all.found,
					done.map((part) => part.quiet ?? '-').join(' / '),
					all.latency,
					all.perHour
				]);
			}
		}
		sections.push(
			`## ${title}\n\n${table(
				[
					'system',
					'names given',
					'WER by evening',
					'WER',
					'known names right',
					'new names right',
					'names invented',
					'wrong speaker',
					'cpWER',
					'speakers found',
					'words in quiet',
					'latency per file',
					'USD per audio hour'
				],
				rows
			)}`
		);
	}

	if (amiReference) {
		const rows: string[][] = [];
		const heard = loudness(
			['A', 'B', 'C', 'D'].map((who) => [who, path.join(out, 'ami', `track-${who}.flac`)])
		);
		for (const system of SYSTEMS) {
			const mixed = load(system.id, 'ami-room', false);
			const separate = tracks(load, system.id, 'ami', ['A', 'B', 'C', 'D'], false);
			for (const [input, transcript] of [
				['far microphone', mixed],
				['headsets', separate?.transcript],
				[
					'headsets, loudest wins',
					separate && {
						...separate.transcript,
						words: separate.transcript.words.filter(
							(word) => word.start === undefined || heard(word.speaker!, word.start)
						)
					}
				]
			] as const) {
				if (!transcript) continue;
				const s = pooled([scored(transcript, amiReference, false)]);
				rows.push([system.id, input, s.wer, s.wrong, s.cpwer, s.found, s.latency, s.perHour]);
			}
		}
		sections.push(
			`## AMI meeting ES2004b, real, human reference\n\n${table(
				[
					'system',
					'input',
					'WER',
					'wrong speaker',
					'cpWER',
					'speakers found',
					'latency',
					'USD per audio hour'
				],
				rows
			)}`
		);
	}

	for (const clip of ['play-en', 'talk-it']) {
		const outputs = SYSTEMS.map((system) => ({
			id: system.id,
			transcript: load(system.id, `${clip}-room`, false)
		})).filter((entry) => entry.transcript !== undefined);
		const words = outputs.map((entry) =>
			entry.transcript!.words.flatMap((word) => normalise(word.text))
		);
		const rows = outputs.map((entry, i) => {
			let disagreement = 0;
			words.forEach((other, j) => {
				if (i !== j) disagreement += align(other, words[i]!).errors / other.length;
			});
			const voices = new Set(
				entry.transcript!.words.map((word) => word.speaker).filter((s) => s !== undefined)
			);
			return [
				entry.id,
				percent(disagreement, words.length - 1),
				String(words[i]!.length),
				voices.size === 0 ? '-' : String(voices.size),
				`${(entry.transcript!.ms / 1000).toFixed(1)} s`
			];
		});
		sections.push(
			`## ${clip}: real, no reference, each system against the others\n\n${table(
				['system', 'mean distance from the others', 'words', 'speakers found', 'latency'],
				rows
			)}`
		);
	}

	const quiet: string[][] = [];
	for (const system of SYSTEMS) {
		for (const vocabulary of [false, true]) {
			const transcript = load(system.id, 'quiet-room', vocabulary);
			if (!transcript) continue;
			const text = transcript.words.map((word) => word.text).join(' ');
			quiet.push([
				system.id,
				vocabulary ? 'yes' : 'no',
				String(transcript.words.flatMap((word) => normalise(word.text)).length),
				text.slice(0, 160).replaceAll('|', '/') || '(nothing)'
			]);
		}
	}
	sections.push(
		`## Fifty seconds of music and silence\n\n${table(['system', 'names given', 'words', 'what it wrote'], quiet)}`
	);
	return sections.join('\n\n');
}

/**
 * Whether a word a headset heard was its wearer's: at that moment no other headset is more than
 * twice as loud. Around a table every microphone hears everybody.
 */
function loudness(files: string[][]): (who: string, at: number) => boolean {
	const tracks = new Map(files.map(([who, file]) => [who!, decode(file!)]));
	const level = (samples: Float32Array, at: number) => {
		const from = Math.floor(at * RATE);
		const window = samples.subarray(from, from + RATE * 0.3);
		let sum = 0;
		for (const sample of window) sum += sample * sample;
		return Math.sqrt(sum / (window.length || 1));
	};
	return (who, at) => {
		const own = level(tracks.get(who)!, at);
		return [...tracks.values()].every((samples) => level(samples, at) <= own * 2);
	};
}

/** One transcript from one file per voice: the file says who spoke, the times say when. */
function tracks(
	load: (system: string, clip: string, vocabulary: boolean) => Transcript | undefined,
	system: string,
	recording: string,
	voices: readonly string[],
	vocabulary: boolean
): { transcript: Transcript } | undefined {
	const parts = voices.map((who) => ({
		who,
		transcript: load(system, `${recording}-track-${who}`, vocabulary)
	}));
	if (parts.some((part) => part.transcript === undefined)) return undefined;
	// Words of one voice stay together unless the other starts later: sort by time, stably.
	const words = parts
		.flatMap(({ who, transcript }) => transcript!.words.map((word) => ({ ...word, speaker: who })))
		.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
	return {
		transcript: {
			words,
			ms: Math.max(...parts.map((part) => part.transcript!.ms)),
			usd: parts.reduce((sum, part) => sum + part.transcript!.usd, 0),
			seconds: parts[0]!.transcript!.seconds
		}
	};
}
