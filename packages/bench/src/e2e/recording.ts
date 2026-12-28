/** Kept apart from `onenote-relations.ts`, which ends in `await main()`, so a test can reach it. */
import { writeFileSync } from 'node:fs';

/** Writes a recorded stream over the last one, unless the run was cut at its budget: half a run
 * would replay as one that never happened. */
export function keepRecording(file: string, events: readonly string[], cut: boolean): void {
	if (cut) {
		console.log(`the run was cut: ${file} is left as it was`);
		return;
	}
	writeFileSync(file, `${events.join('\n')}\n`);
}
