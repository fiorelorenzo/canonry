/**
 * The money of the image study (LOR-2270): one ceiling for the whole study, kept on disk so that
 * a second run, or one after a kill, counts what the first one paid. A call is reserved before it
 * leaves at the most it can cost and settled at what it did cost; a reservation that never
 * settles stays counted.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type Provider = 'gateway' | 'replicate';

/** What the study may bill in all, both providers, every run. A flag can only lower it. */
export const CEILING_USD = 5;
/** Replicate's credit is the one production's pictures run on. */
export const REPLICATE_CEILING_USD = 2.5;
/** The gateway's credit is production's too: no request leaves that could take it under this. */
export const GATEWAY_FLOOR_USD = 7;

export class SpendStop extends Error {
	constructor(
		public readonly scope: 'study' | Provider,
		message: string
	) {
		super(message);
		this.name = 'SpendStop';
	}
}

interface Line {
	provider: Provider;
	label: string;
	usd: number;
}

export interface StudyLedger {
	spentUsd(provider?: Provider): number;
	/** Throws `SpendStop` when `usd` does not fit; otherwise returns what swaps the reservation
	 * for the bill. */
	reserve(provider: Provider, usd: number, label: string): (billedUsd: number) => void;
}

function read(file: string): Line[] {
	let text: string;
	try {
		text = readFileSync(file, 'utf8');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw error;
	}
	return text
		.split('\n')
		.filter((line) => line !== '')
		.map((line, at) => {
			const parsed = JSON.parse(line) as Partial<Line>;
			if (!Number.isFinite(parsed.usd) || !parsed.provider) {
				throw new Error(`${file}: line ${at + 1} is not a spend line, and is not read as zero`);
			}
			return parsed as Line;
		});
}

export function openStudyLedger(file: string, ceilingUsd = CEILING_USD): StudyLedger {
	mkdirSync(path.dirname(file), { recursive: true });
	const limit = Math.min(ceilingUsd, CEILING_USD);
	const totals: Record<Provider, number> = { gateway: 0, replicate: 0 };
	for (const line of read(file)) totals[line.provider] += line.usd;

	function append(line: Line): void {
		appendFileSync(file, `${JSON.stringify(line)}\n`);
		totals[line.provider] += line.usd;
	}

	const spentUsd = (provider?: Provider) =>
		provider ? totals[provider] : totals.gateway + totals.replicate;

	return {
		spentUsd,
		reserve(provider, usd, label) {
			const epsilon = 1e-9;
			if (spentUsd() + usd > limit + epsilon) {
				throw new SpendStop(
					'study',
					`${label}: ${usd.toFixed(3)} USD does not fit the ${limit} USD ceiling, ${spentUsd().toFixed(3)} spent`
				);
			}
			if (provider === 'replicate' && totals.replicate + usd > REPLICATE_CEILING_USD + epsilon) {
				throw new SpendStop(
					'replicate',
					`${label}: Replicate may bill ${REPLICATE_CEILING_USD} USD, ${totals.replicate.toFixed(3)} spent`
				);
			}
			append({ provider, label, usd });
			let settled = false;
			return (billedUsd) => {
				if (settled) return;
				settled = true;
				append({ provider, label, usd: billedUsd - usd });
			};
		}
	};
}

/** Refuses a gateway request that could take the balance under the floor. */
export function checkGatewayFloor(balanceUsd: number, reserveUsd: number): void {
	if (!Number.isFinite(balanceUsd) || balanceUsd - reserveUsd < GATEWAY_FLOOR_USD) {
		throw new SpendStop(
			'gateway',
			`the gateway has ${balanceUsd} USD: this request could take it under ${GATEWAY_FLOOR_USD}`
		);
	}
}
