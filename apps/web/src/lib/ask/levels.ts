export type AskDetailLevel = '1_line' | 'short' | 'normal' | 'detailed' | 'full';

export const ASK_DETAIL_LEVELS: readonly AskDetailLevel[] = [
	'1_line',
	'short',
	'normal',
	'detailed',
	'full'
];

/** The level one step shorter (-1) or deeper (1), or `null` at either end: what "Shorter" and
 * "Go deeper" ask again at (LOR-2256). */
export function stepLevel(level: AskDetailLevel, step: -1 | 1): AskDetailLevel | null {
	return ASK_DETAIL_LEVELS[ASK_DETAIL_LEVELS.indexOf(level) + step] ?? null;
}
