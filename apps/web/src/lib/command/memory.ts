/**
 * What the GM keeps choosing instead of the suggested line, for words of the same shape. Kept
 * while the page lives and nowhere else.
 */
import type { ChoiceKind } from './choose.ts';

/** How many times the same correction before it becomes the line Enter does. */
const TIMES = 2;

export type Memory = Map<string, { kind: ChoiceKind; times: number }>;

export function learned(memory: Memory, shape: string): ChoiceKind | null {
	const kept = memory.get(shape);
	return kept && kept.times >= TIMES ? kept.kind : null;
}

/** Called for every line run: choosing the suggested one again forgets the correction. */
export function remember(memory: Memory, shape: string, chosen: ChoiceKind, suggested: ChoiceKind) {
	if (chosen === suggested) {
		memory.delete(shape);
		return;
	}
	const kept = memory.get(shape);
	memory.set(shape, { kind: chosen, times: kept?.kind === chosen ? kept.times + 1 : 1 });
}
