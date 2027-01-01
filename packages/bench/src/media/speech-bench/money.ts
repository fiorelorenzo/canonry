/**
 * The money of the speech study (LOR-1228): one ceiling for the whole study, on disk so a second
 * run counts what the first paid, and a floor under the gateway balance, which is production's.
 * A gateway call bills what `providerMetadata.gateway.cost` says; a Replicate prediction bills its
 * run time at the hardware's public rate.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { gatewayBalance } from '../../models/credits.js';

export const CEILING_USD = 8;
export const GATEWAY_FLOOR_USD = 12;

export type Provider = 'gateway' | 'replicate';

const lineSchema = z.object({ usd: z.number() });

export interface Money {
	spent(): number;
	/** Throws when the study or the gateway floor has no room for `reserveUsd` more. */
	check(provider: Provider, reserveUsd: number): Promise<void>;
	record(provider: Provider, label: string, usd: number): void;
}

export function openMoney(file: string): Money {
	mkdirSync(path.dirname(file), { recursive: true });
	let total = 0;
	try {
		for (const line of readFileSync(file, 'utf8').split('\n')) {
			if (line !== '') total += lineSchema.parse(JSON.parse(line)).usd;
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
	}
	let calls = 0;
	return {
		spent: () => total,
		async check(provider, reserveUsd) {
			if (total + reserveUsd > CEILING_USD) {
				throw new Error(`study ceiling: ${total.toFixed(2)} of ${CEILING_USD} USD spent`);
			}
			// The balance endpoint is read every tenth gateway call: a call here costs cents at most.
			if (provider === 'gateway' && calls++ % 10 === 0) {
				const { balanceUsd } = await gatewayBalance();
				if (balanceUsd - reserveUsd < GATEWAY_FLOOR_USD) {
					throw new Error(`gateway floor: ${balanceUsd.toFixed(2)} USD left`);
				}
			}
		},
		record(provider, label, usd) {
			total += usd;
			appendFileSync(file, `${JSON.stringify({ provider, label, usd })}\n`);
		}
	};
}
