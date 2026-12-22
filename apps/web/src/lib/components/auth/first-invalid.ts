import { tick } from 'svelte';

/** After a refused submit, puts the caret in the first field that is wrong. */
export async function focusFirstInvalid(form: HTMLFormElement): Promise<void> {
	await tick();
	form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
