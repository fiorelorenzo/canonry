/**
 * The one toast (docs/ux/GRAMMAR.md): a line saying what just happened, with Undo when it can
 * be taken back. `Toaster`, mounted by the shell, draws it, so it outlives the page that
 * raised it.
 */
export interface Notification {
	id: number;
	text: string;
	undo?: () => void;
}

export const toasts = $state<{ current: Notification | null }>({ current: null });

let next = 0;

export function toast(text: string, undo?: () => void): void {
	toasts.current = { id: ++next, text, undo };
}
