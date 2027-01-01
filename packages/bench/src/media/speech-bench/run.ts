/**
 * The speech study (LOR-1228, and the first half of LOR-1321): which model transcribes a played
 * evening, and which turns the transcript into a recap. `docs/models.md` has what it found.
 *
 *   vera secret run canonry-env -- pnpm --filter @canonry/bench speech-bench -- <stage...> --out <dir>
 *
 * Stages: `audio` (the two made evenings), `real` (the licensed recordings), `transcribe` (every
 * system on every mixed recording, with and without the names), `tracks` (one file per voice, for
 * `--systems`), `long` (three hours of play, for `--systems`), `names` (the second pass on names),
 * `recap` and `recap-long` (`--systems` names the transcriber they read), `judge`, `report`.
 * Everything is kept under `--out` and only what is missing is asked for; `money.ts` holds the
 * ceiling. The audio is not committed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { dataDir } from '../../env.js';
import { decode, produce, RATE, SPEAKERS } from './audio.js';
import { openMoney } from './money.js';
import { correctNames } from './names.js';
import { prepareLong, prepareReal } from './real.js';
import { judgeRecaps, recapReport, writeRecaps } from './recap.js';
import { report } from './report.js';
import { EVENINGS } from './scripts.js';
import { SYSTEMS, type System, type Transcript } from './transcribe.js';
import { VOCABULARY } from './world.js';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { out: { type: 'string' }, systems: { type: 'string' } }
});
const out = path.resolve(values.out ?? path.join(dataDir, 'speech-bench'));
const money = openMoney(path.join(out, 'spend.jsonl'));
const chosen = values.systems?.split(',');
const systems = SYSTEMS.filter((system) => !chosen || chosen.includes(system.id));

export interface Clip {
	/** `<recording>/<file>`, the file without its extension. */
	id: string;
	language: 'it' | 'en';
	/** Whether the world's names are spoken in it, so that giving them means something. */
	world: boolean;
}

const MIXED: readonly Clip[] = [
	{ id: 'it/room', language: 'it', world: true },
	{ id: 'en/room', language: 'en', world: true },
	{ id: 'ami/room', language: 'en', world: false },
	{ id: 'play-en/room', language: 'en', world: false },
	{ id: 'talk-it/room', language: 'it', world: false },
	{ id: 'quiet/room', language: 'it', world: true }
];

const TRACKS: readonly Clip[] = [
	...(['it', 'en'] as const).flatMap((language) =>
		SPEAKERS.map((who) => ({ id: `${language}/track-${who}`, language, world: true }))
	),
	...['A', 'B', 'C', 'D'].map((who) => ({
		id: `ami/track-${who}`,
		language: 'en' as const,
		world: false
	}))
];

/** The made evening's break with music and its silence after the players left, and nothing else. */
function quietProbe(): void {
	const file = path.join(out, 'quiet', 'room.flac');
	if (existsSync(file)) return;
	const timeline = z
		.object({
			quiet: z.array(z.object({ kind: z.string(), start: z.number(), end: z.number() }))
		})
		.parse(JSON.parse(readFileSync(path.join(out, 'it', 'timeline.json'), 'utf8')));
	const filter = timeline.quiet
		.map(
			(cut, at) =>
				`[0]atrim=${(cut.start + 0.5).toFixed(2)}:${(cut.end - 0.5).toFixed(2)},asetpts=PTS-STARTPTS[a${at}]`
		)
		.join(';');
	mkdirSync(path.dirname(file), { recursive: true });
	execFileSync('ffmpeg', [
		'-v',
		'error',
		'-y',
		'-i',
		path.join(out, 'it', 'room.flac'),
		'-filter_complex',
		`${filter};${timeline.quiet.map((_, at) => `[a${at}]`).join('')}concat=n=${timeline.quiet.length}:v=0:a=1`,
		file
	]);
}

/** Every system is sent the same bytes: mono 16 kHz MP3 at 64 kbit/s. */
function compressed(clip: Clip): { file: string; seconds: number } {
	const source = path.join(out, `${clip.id}.flac`);
	const file = path.join(out, 'upload', `${clip.id.replace('/', '-')}.mp3`);
	if (!existsSync(file)) {
		mkdirSync(path.dirname(file), { recursive: true });
		execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-b:a', '64k', file]);
	}
	return { file, seconds: decode(source).length / RATE };
}

export function transcriptFile(system: string, clip: string, vocabulary: boolean): string {
	return path.join(
		out,
		'transcripts',
		system,
		`${clip.replace('/', '-')}${vocabulary ? '.vocab' : ''}.json`
	);
}

async function ask(system: System, clips: readonly Clip[], vocabularies: boolean[]) {
	for (const clip of clips) {
		const audio = compressed(clip);
		for (const vocabulary of vocabularies) {
			if (vocabulary && (!system.vocabulary || !clip.world)) continue;
			const target = transcriptFile(system.id, clip.id, vocabulary);
			if (existsSync(target)) continue;
			let transcript: Transcript;
			try {
				transcript = await system.transcribe(money, {
					...audio,
					language: clip.language,
					vocabulary: vocabulary ? VOCABULARY : null
				});
			} catch (error) {
				// One system refusing must not lose the others' run; the next run asks again.
				console.error(`${system.id} ${clip.id}: ${String(error).slice(0, 400)}`);
				continue;
			}
			mkdirSync(path.dirname(target), { recursive: true });
			writeFileSync(target, JSON.stringify(transcript));
			console.log(
				`${system.id} ${clip.id}${vocabulary ? ' +names' : ''}: ${transcript.words.length} words, ` +
					`${(transcript.ms / 1000).toFixed(1)} s, ${transcript.usd.toFixed(4)} USD`
			);
		}
	}
}

for (const stage of positionals) {
	if (stage === 'audio') {
		for (const evening of EVENINGS) {
			const timeline = await produce(money, evening, path.join(out, evening.id));
			console.log(evening.id, timeline.turns.length, 'turns,', timeline.seconds.toFixed(0), 's');
		}
	} else if (stage === 'real') {
		await prepareReal(out);
	} else if (stage === 'transcribe') {
		quietProbe();
		await Promise.all(systems.map((system) => ask(system, MIXED, [false, true])));
	} else if (stage === 'tracks') {
		await Promise.all(systems.map((system) => ask(system, TRACKS, [system.vocabulary])));
		// A system with names also has no-name tracks where the clip holds none of the world.
		await Promise.all(
			systems.map((system) =>
				ask(
					system,
					TRACKS.filter((clip) => !clip.world),
					[false]
				)
			)
		);
	} else if (stage === 'long') {
		const clips = (await prepareLong(out)).map((id) => ({
			id,
			language: 'en' as const,
			world: false
		}));
		for (const system of systems) await ask(system, clips, [false]);
	} else if (stage === 'names') {
		console.log(await correctNames(money, out));
	} else if (stage === 'recap' || stage === 'recap-long') {
		if (systems.length !== 1) throw new Error('name one transcriber with --systems');
		await writeRecaps(money, out, systems[0]!.id, { long: stage === 'recap-long' });
	} else if (stage === 'judge') {
		await judgeRecaps(money, out);
	} else if (stage === 'report') {
		console.log(report(out));
		console.log(recapReport(out));
	} else {
		throw new Error(`no stage "${stage}"`);
	}
}
console.log('spent', money.spent().toFixed(3), 'USD');
