/**
 * The theme switched from the one field, where the GM stands, with the way back offered
 * (LOR-2256). The app's is the setting's own; the table's is its own choice.
 */
import { invalidateAll } from '$app/navigation';
import { toast } from '#lib/components/ui/toast/index.ts';
import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
import {
	applyThemePreferenceToDocument,
	tableThemeCookie,
	type TableTheme,
	type ThemePreference
} from '#lib/theme.ts';

async function keep(preference: ThemePreference): Promise<void> {
	applyThemePreferenceToDocument(document, preference);
	const body = new FormData();
	body.set('preference', preference);
	await fetch('/settings/appearance', {
		method: 'POST',
		body,
		headers: { 'x-sveltekit-action': 'true' }
	});
	await invalidateAll();
}

function keepTable(theme: TableTheme): void {
	shellLayoutState.tableTheme = theme;
	document.cookie = tableThemeCookie(theme);
}

export function switchTheme(input: {
	theme: TableTheme;
	onTable: boolean;
	/** What the page's own data says is set now. */
	app: ThemePreference;
	table: TableTheme;
	said: string;
}): void {
	const { theme, onTable, app, said } = input;
	const before = shellLayoutState.tableTheme ?? input.table;
	if (onTable) {
		keepTable(theme);
		toast(said, () => keepTable(before));
	} else {
		void keep(theme);
		toast(said, () => void keep(app));
	}
}
