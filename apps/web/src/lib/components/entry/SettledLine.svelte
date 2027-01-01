<script lang="ts">
	/** What a decision did, where its buttons were, with the way back. */
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		words,
		busy = false,
		locale,
		onUndo
	}: {
		words: string;
		busy?: boolean;
		locale: Locale;
		onUndo: () => void;
	} = $props();
</script>

<Notice role="status">
	<span class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
		{words}
		<Button type="button" variant="ghost" size="sm" disabled={busy} onclick={onUndo}>
			{messages(locale).entry.page.undo}
		</Button>
	</span>
</Notice>
