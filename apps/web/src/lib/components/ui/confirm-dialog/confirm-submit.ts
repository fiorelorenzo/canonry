/**
 * What `ConfirmDialog` does with its answer. A refusal keeps the dialog, says why and reads the
 * page again, so the next press acts on what is there now.
 */
import type { SubmitFunction } from '$app/forms';
import { invalidateAll } from '$app/navigation';

export function confirmSubmit(on: {
	/** The sentence for a refusal the action did not word. */
	fallback: () => string;
	busy: (busy: boolean) => void;
	error: (text: string | undefined) => void;
	done: () => void;
}): SubmitFunction {
	return () => {
		on.busy(true);
		on.error(undefined);
		return async ({ result, update }) => {
			on.busy(false);
			if (result.type === 'error') return on.error(on.fallback());
			await update();
			if (result.type === 'failure') {
				const data = result.data as Record<string, unknown> | undefined;
				const said = data?.error ?? data?.message;
				on.error(typeof said === 'string' ? said : on.fallback());
				await invalidateAll();
				return;
			}
			on.done();
		};
	};
}
