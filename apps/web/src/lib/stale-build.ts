/**
 * A deploy takes the files of the build before it away, so a tab opened before it fails to fetch
 * the next one it needs (LOR-2282). When the server answers with another build, the page is loaded
 * again, once, and what was typed and not sent is put back: the question in the field, and the
 * fields that are on the page when it is back (one inside a closed dialog is not). Offline, or with
 * the same build, the page is left as it is. The writing room keeps its own drafts.
 */
import { page, updated } from '$app/state';
import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';

const KEY = 'canonry:stale-build';
/** A second failure this soon is not an old tab: loading again would not end. */
const ONCE_IN_MS = 60_000;
/** Typed longer ago than this, a text is no longer put back. */
const KEPT_FOR_MS = 10 * 60_000;
const TYPED =
	'textarea, input:not([type]), input[type=text], input[type=search], input[type=email]';

interface Kept {
	at: number;
	/** Whose text it is: nobody else is shown it. */
	userId: string | null;
	path: string;
	ask: string;
	fields: [string, string][];
}

function kept(): Kept | null {
	const stored = sessionStorage.getItem(KEY);
	return stored ? (JSON.parse(stored) as Kept) : null;
}

export async function reloadForNewBuild(): Promise<void> {
	if (!(await updated.check().catch(() => false))) return;
	const before = kept();
	if (before && Date.now() - before.at < ONCE_IN_MS) return;
	const fields = [...document.querySelectorAll<HTMLInputElement>(TYPED)]
		.filter((field) => field.type !== 'password' && field.value !== field.defaultValue)
		.map((field): [string, string] => [field.id || field.name, field.value])
		.filter(([key]) => key !== '');
	const typed: Kept = {
		at: Date.now(),
		userId: (page.data?.user as { id: string } | null | undefined)?.id ?? null,
		path: location.pathname,
		ask: quickAskState.draft,
		fields
	};
	sessionStorage.setItem(KEY, JSON.stringify(typed));
	location.reload();
}

/** Once the page is alive again, for the account now signed in. */
export function restoreTyped(userId?: string): void {
	const typed = kept();
	if (!typed) return;
	const theirs = typed.userId === (userId ?? null) && Date.now() - typed.at <= KEPT_FOR_MS;
	if (theirs && typed.path !== location.pathname) return;
	// The time stays, so that a file still missing does not load the page for ever.
	sessionStorage.setItem(KEY, JSON.stringify({ ...typed, path: '', ask: '', fields: [] }));
	if (!theirs) return;
	quickAskState.draft ||= typed.ask;
	for (const [key, value] of typed.fields) {
		const field = (document.getElementById(key) ??
			document.getElementsByName(key)[0]) as HTMLInputElement | null;
		if (!field) continue;
		field.value = value;
		field.dispatchEvent(new Event('input', { bubbles: true }));
	}
}
