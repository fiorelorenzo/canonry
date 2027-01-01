/**
 * The real recordings, cut to about nine minutes each. Nothing of them is committed.
 *
 * - AMI meeting ES2004b (CC BY 4.0): four people at a table, human transcripts with a time per
 *   word, one distant microphone and one headset each. The only real audio here with a reference.
 * - Librarians and Leviathans, "Necropolitans" 002 (CC0): an English actual play.
 * - Aperitivo Ludico 10 (CC0): Italian speakers talking about role playing. Not a play session.
 *
 * The last two have no human transcript: they are compared across systems, not scored.
 */
import { execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { RefWord } from './score.js';

const AMI = 'https://groups.inf.ed.ac.uk/ami';
/** The words file letter of each headset channel, from the corpus' meetings.xml. */
const AMI_CHANNELS = { A: 0, B: 1, C: 2, D: 3 } as const;
const AMI_FROM = 600;
const AMI_SECONDS = 540;

const SINGLE = {
	'play-en': {
		url: 'https://archive.org/download/lnl_pfrpg_necropolitans/L%26L%20Necropolitans%20002%20I%27m%20going%20to%20keep%20saying%20yes%20until%20I%20don%27t%20fall%20in%20the%20big%20hole.mp3',
		from: 900
	},
	'talk-it': {
		url: 'https://archive.org/download/AperitivoLudico10FantasmiAssassiniMaPoiNeancheTantoSeDaiLoroUnBiscotto/aperitivo%20ludico%2010%20-%20Fantasmi%20assassini%20ma%20poi%20neanche%20tanto%20se%20dai%20loro%20un%20biscotto.mp3',
		from: 240
	}
} as const;

/** Three more episodes of the same CC0 play, whole: about three hours, for the long evening. */
const LONG = [
	'003%20One%20does%20not%20simply%20walk%20through%20More%20Doors',
	'004%20That%20one%20was%20completely%20harmless',
	'005%20Are%20you%20sure%20you%27re%20a%20barbarian'
];

/** `dir/long-<n>/room.flac`. */
export async function prepareLong(dir: string): Promise<string[]> {
	const sources = path.join(dir, 'sources');
	mkdirSync(sources, { recursive: true });
	const ids: string[] = [];
	for (const [at, title] of LONG.entries()) {
		const id = `long-${at + 1}`;
		const file = path.join(sources, `${id}.mp3`);
		await download(
			`https://archive.org/download/lnl_pfrpg_necropolitans/L%26L%20Necropolitans%20${title}.mp3`,
			file
		);
		mkdirSync(path.join(dir, id), { recursive: true });
		cut(0, 7200, file, path.join(dir, id, 'room.flac'));
		ids.push(`${id}/room`);
	}
	return ids;
}

async function download(url: string, file: string): Promise<void> {
	if (existsSync(file)) return;
	const response = await fetch(url);
	if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
	await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
}

function cut(from: number, seconds: number, source: string, target: string): void {
	execFileSync('ffmpeg', [
		'-v',
		'error',
		'-y',
		'-ss',
		String(from),
		'-t',
		String(seconds),
		'-i',
		source,
		'-ac',
		'1',
		'-ar',
		'16000',
		target
	]);
}

/** `dir/ami/{room,track-A..D}.flac` and `reference.json`; `dir/<play>/room.flac`. */
export async function prepareReal(dir: string): Promise<void> {
	const sources = path.join(dir, 'sources');
	mkdirSync(sources, { recursive: true });
	for (const [id, { url, from }] of Object.entries(SINGLE)) {
		const file = path.join(sources, `${id}.mp3`);
		await download(url, file);
		mkdirSync(path.join(dir, id), { recursive: true });
		cut(from, AMI_SECONDS, file, path.join(dir, id, 'room.flac'));
	}

	const ami = path.join(dir, 'ami');
	mkdirSync(ami, { recursive: true });
	const audio = `${AMI}/AMICorpusMirror/amicorpus/ES2004b/audio`;
	const room = path.join(sources, 'ES2004b.Array1-01.wav');
	await download(`${audio}/ES2004b.Array1-01.wav`, room);
	cut(AMI_FROM, AMI_SECONDS, room, path.join(ami, 'room.flac'));
	const annotations = path.join(sources, 'ami_public_manual_1.6.2.zip');
	await download(`${AMI}/AMICorpusAnnotations/ami_public_manual_1.6.2.zip`, annotations);
	execFileSync('unzip', ['-o', '-q', annotations, 'words/ES2004b.*', '-d', sources]);
	const reference: RefWord[] = [];
	for (const [speaker, channel] of Object.entries(AMI_CHANNELS)) {
		const headset = path.join(sources, `ES2004b.Headset-${channel}.wav`);
		await download(`${audio}/ES2004b.Headset-${channel}.wav`, headset);
		cut(AMI_FROM, AMI_SECONDS, headset, path.join(ami, `track-${speaker}.flac`));
		const xml = readFileSync(path.join(sources, 'words', `ES2004b.${speaker}.words.xml`), 'latin1');
		for (const match of xml.matchAll(/<w [^>]*starttime="([\d.]+)"[^>]*?>([^<]*)<\/w>/g)) {
			const start = Number(match[1]) - AMI_FROM;
			if (start < 0 || start >= AMI_SECONDS || match[0].includes('punc="true"')) continue;
			const text = match[2]!.replaceAll('&#39;', "'").replaceAll('&apos;', "'");
			reference.push({ text, speaker, start });
		}
	}
	reference.sort((a, b) => a.start - b.start);
	writeFileSync(path.join(ami, 'reference.json'), JSON.stringify(reference));
}
