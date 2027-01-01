<script lang="ts">
	/** The writing room's menu, about names: linking them as they are typed, and what the double
	 * underline means while the text has one. */
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		locale,
		linking,
		ambiguous,
		onLinking
	}: {
		locale: Locale;
		linking: boolean;
		ambiguous: boolean;
		onLinking: (on: boolean) => void;
	} = $props();
	const t = $derived(messages(locale).entry.editor.names);
</script>

<DropdownMenu.CheckboxItem checked={linking} onCheckedChange={onLinking}>
	{t.linkAsYouType}
</DropdownMenu.CheckboxItem>
{#if ambiguous}
	<p class="max-w-64 px-2 py-1.5 text-meta text-muted">
		<span class="name-ambiguous">{t.sample}</span>
		{t.ambiguous}
	</p>
{/if}
