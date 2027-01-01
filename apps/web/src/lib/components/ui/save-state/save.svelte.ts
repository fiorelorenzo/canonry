/**
 * How a settings control saves (docs/ux/GRAMMAR.md): it says it is saving, then that it
 * saved, or why it did not, beside the control that saved. `submit` is the form's
 * `use:enhance` callback; the control's values stay as the person left them.
 */
import type { SubmitFunction } from '$app/forms';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export class Save {
	status = $state<SaveStatus>('idle');
	/** The action's own sentence for a refused save, when it gave one. */
	error = $state<string>();
	readonly #errorOf: (data: Record<string, unknown> | undefined) => unknown;
	readonly #reset: boolean;

	/** `reset` empties the form once it has saved, for a password. */
	constructor(
		errorOf: (data: Record<string, unknown> | undefined) => unknown = (data) =>
			data?.error ?? data?.message,
		{ reset = false }: { reset?: boolean } = {}
	) {
		this.#errorOf = errorOf;
		this.#reset = reset;
	}

	get busy(): boolean {
		return this.status === 'saving';
	}

	submit: SubmitFunction = () => {
		this.status = 'saving';
		this.error = undefined;
		return async ({ result, update }) => {
			// An unexpected failure keeps the page and what was typed, never the error page.
			if (result.type === 'error') {
				this.status = 'error';
				return;
			}
			await update({ reset: this.#reset && result.type === 'success' });
			if (result.type === 'failure') {
				const said = this.#errorOf(result.data as Record<string, unknown> | undefined);
				this.error = typeof said === 'string' ? said : undefined;
				this.status = 'error';
			} else {
				this.status = 'saved';
			}
		};
	};
}
