/**
 * The theme switched from the one field, where the GM stands, with the way back offered
 * (LOR-2256).
 */
import { invalidateAll } from '$app/navigation';
import { toast } from '#lib/components/ui/toast/index.ts';
import { applyThemePreferenceToDocument, type ThemePreference } from '#lib/theme.ts';

/** Sets the account's theme and draws it at once. */
export async function keepTheme(preference: ThemePreference): Promise<void> {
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

export function switchTheme(input: {
	theme: 'light' | 'dark';
	/** What the page's own data says is set now. */
	app: ThemePreference;
	said: string;
}): void {
	const { theme, app, said } = input;
	void keepTheme(theme);
	toast(said, () => void keepTheme(app));
}
