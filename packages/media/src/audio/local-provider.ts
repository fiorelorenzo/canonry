/**
 * Sounds from Stable Audio 3 Small SFX on our own machine (LOR-2292). A render is queued for the
 * worker, then goes through the chain and its gate (chain.ts) and the speech check; one that
 * fails is rendered once more with another seed, and one that fails twice is not charged.
 */
import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ModelCallAgent } from '@canonry/ai';
import { deleteSoundJob, enqueueSoundJob, soundJobState, type Db } from '@canonry/db';
import { decodeWav, processBed, processEffect, type GateReason, type Pcm } from './chain.js';
import { encodeMp3 } from './encode.js';
import {
	chargeAndRecordLayer,
	type AudioGenerateInput,
	type AudioProvider,
	type GeneratedAudio
} from './provider.js';
import { isComposedPrompt } from './words.js';

export const LOCAL_SOUND_PROVIDER = 'canonry';
export const LOCAL_SOUND_MODEL_ID = 'stable-audio-3-small-sfx';

/** A minute's loop is rendered longer: the fades are cut and three seconds go into the join.
 * 65 s is the longest the runner renders at its 65 s step. */
const BED_SECONDS = 60;
const BED_RENDER_SECONDS = 65;
const EFFECT_RENDER_SECONDS = 6;
const ATTEMPTS = 2;
/** How long one render may take to come back, its wait in the queue included. */
const JOB_TIMEOUT_MS = 5 * 60_000;
/** How long a render may sit unclaimed while nothing else is being rendered. */
const IDLE_TIMEOUT_MS = 60_000;

/** The worker did not answer: off, without its weights, or failing. */
export class LocalSoundUnavailableError extends Error {
	constructor(reason: string) {
		super(`the sound worker did not make the sound: ${reason}`);
		this.name = 'LocalSoundUnavailableError';
	}
}

export class SoundRefusedError extends Error {
	constructor(public readonly reason: GateReason | 'speech') {
		super(`both renders were refused: ${reason}`);
		this.name = 'SoundRefusedError';
	}
}

export interface LocalAudioProviderDeps {
	db: Db;
	agent: ModelCallAgent;
	/** True when a listening model hears words in the MP3. */
	hearsWords: (audio: Uint8Array, input: AudioGenerateInput) => Promise<boolean>;
	/** Test seams. */
	pollMs?: number;
	timeoutMs?: number;
	idleTimeoutMs?: number;
	encode?: (pcm: Pcm) => Promise<Uint8Array>;
}

export class LocalAudioProvider implements AudioProvider {
	readonly provider = LOCAL_SOUND_PROVIDER;
	readonly modelId = LOCAL_SOUND_MODEL_ID;

	constructor(private readonly deps: LocalAudioProviderDeps) {}

	async generate(input: AudioGenerateInput): Promise<GeneratedAudio> {
		// The one place a prompt leaves for the generator: nothing outside the closed list does.
		if (!isComposedPrompt(input.prompt)) {
			throw new Error('a prompt that was not composed from the word list');
		}
		return chargeAndRecordLayer({
			db: this.deps.db,
			userId: input.userId,
			universeId: input.universeId,
			agent: this.deps.agent,
			operation: input.operation,
			provider: this.provider,
			modelId: this.modelId,
			modelParams: { currency: 'USD', pricePerProviderCredit: 0 },
			holdId: input.holdId,
			fn: async () => {
				const output = await this.make(input);
				await input.keep?.(output);
				return { output, providerCredits: 0 };
			}
		});
	}

	private async make(input: AudioGenerateInput): Promise<GeneratedAudio> {
		let refused: GateReason | 'speech' = 'speech';
		for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
			const raw = decodeWav(
				await this.render(input.prompt, input.loop ? BED_RENDER_SECONDS : EFFECT_RENDER_SECONDS)
			);
			const done = input.loop ? processBed(raw, BED_SECONDS) : processEffect(raw);
			if (!done.ok) {
				refused = done.reason;
				continue;
			}
			const bytes = await (this.deps.encode ?? encodeMp3)(done.pcm);
			if (await this.deps.hearsWords(bytes, input)) {
				refused = 'speech';
				continue;
			}
			return { bytes, mimeType: 'audio/mpeg' };
		}
		throw new SoundRefusedError(refused);
	}

	private async render(prompt: string, seconds: number): Promise<Uint8Array> {
		const { db, pollMs = 1000, timeoutMs = JOB_TIMEOUT_MS } = this.deps;
		const id = await enqueueSoundJob(db, { prompt, seconds, seed: randomInt(2 ** 31 - 1) });
		try {
			const started = Date.now();
			let idleSince = started;
			while (Date.now() - started < timeoutMs) {
				await sleep(pollMs);
				const state = await soundJobState(db, id);
				if (!state) throw new LocalSoundUnavailableError('the job is gone');
				if (state.status === 'done' && state.audio) return state.audio;
				if (state.status === 'failed') {
					throw new LocalSoundUnavailableError(state.error ?? 'failed');
				}
				if (state.working) idleSince = Date.now();
				else if (Date.now() - idleSince > (this.deps.idleTimeoutMs ?? IDLE_TIMEOUT_MS)) {
					throw new LocalSoundUnavailableError('no worker took the job');
				}
			}
			throw new LocalSoundUnavailableError('timeout');
		} finally {
			await deleteSoundJob(db, id);
		}
	}
}
