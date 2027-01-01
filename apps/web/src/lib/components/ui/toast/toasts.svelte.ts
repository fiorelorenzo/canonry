/**
 * The one toast (docs/ux/GRAMMAR.md): a line saying what just happened, with Undo when it can
 * be taken back. `Toaster`, mounted by the shell, draws it, so it outlives the page that
 * raised it.
 */
export interface Notification {
	id: number;
	text: string;
	undo?: () => void;
	/** The way on from news, where there is nothing to undo. */
	action?: { label: string; run: () => void };
	/** Runs once Undo can no longer be pressed: the toast left, or another took its place. */
	gone?: () => void;
}

export const toasts = $state<{ current: Notification | null }>({ current: null });

let next = 0;

export function toast(text: string, undo?: () => void, gone?: () => void): void {
	toasts.current?.gone?.();
	toasts.current = { id: ++next, text, undo, gone };
}

/** News with somewhere to go about it. */
export function tell(text: string, label: string, run: () => void): void {
	toasts.current?.gone?.();
	toasts.current = { id: ++next, text, action: { label, run } };
}
