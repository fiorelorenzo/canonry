import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CEILING_USD, checkGatewayFloor, openStudyLedger, SpendStop } from './ledger.js';

let dir: string;
let file: string;
beforeEach(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'image-ledger-'));
	file = path.join(dir, 'spend.jsonl');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const scopeOf = (fn: () => unknown) => {
	try {
		fn();
	} catch (error) {
		if (error instanceof SpendStop) return error.scope;
		throw error;
	}
	return null;
};

describe('the study ledger', () => {
	it('refuses a call that would pass the ceiling, counting what is still in flight', () => {
		const ledger = openStudyLedger(file, 1);
		ledger.reserve('gateway', 0.6, 'a');
		expect(scopeOf(() => ledger.reserve('gateway', 0.6, 'b'))).toBe('study');
		expect(ledger.spentUsd()).toBeCloseTo(0.6);
	});

	it('gives back what a call did not cost', () => {
		const ledger = openStudyLedger(file, 1);
		ledger.reserve('gateway', 0.6, 'a')(0.1);
		ledger.reserve('gateway', 0.6, 'b');
		expect(ledger.spentUsd()).toBeCloseTo(0.7);
	});

	it('counts what an earlier run paid, and what a killed one had in flight', () => {
		const first = openStudyLedger(file, 1);
		first.reserve('gateway', 0.3, 'paid')(0.25);
		first.reserve('replicate', 0.4, 'killed before its bill');
		const second = openStudyLedger(file, 1);
		expect(second.spentUsd()).toBeCloseTo(0.65);
		expect(scopeOf(() => second.reserve('gateway', 0.4, 'c'))).toBe('study');
	});

	it('cannot be given a ceiling above the study one', () => {
		const ledger = openStudyLedger(file, 100);
		expect(scopeOf(() => ledger.reserve('gateway', CEILING_USD + 0.01, 'a'))).toBe('study');
	});

	it("stops Replicate at its own ceiling and leaves the gateway's arms running", () => {
		const ledger = openStudyLedger(file);
		ledger.reserve('replicate', 2.4, 'a')(2.4);
		expect(scopeOf(() => ledger.reserve('replicate', 0.2, 'b'))).toBe('replicate');
		expect(scopeOf(() => ledger.reserve('gateway', 0.2, 'c'))).toBeNull();
	});

	it('refuses a ledger it cannot read rather than reading it as zero', () => {
		writeFileSync(file, '{"provider":"gateway","label":"a","usd":"lots"}\n');
		expect(() => openStudyLedger(file)).toThrow(/line 1/);
	});

	it('keeps the gateway above its floor', () => {
		expect(scopeOf(() => checkGatewayFloor(7.05, 0.04))).toBeNull();
		expect(scopeOf(() => checkGatewayFloor(7.03, 0.04))).toBe('gateway');
		expect(scopeOf(() => checkGatewayFloor(Number.NaN, 0.01))).toBe('gateway');
	});
});
