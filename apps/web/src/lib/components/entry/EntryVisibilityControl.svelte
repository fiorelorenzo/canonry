<!--
	LOR-1679: whether an entry can ever be revealed, and the one control that changes it. It sits
	beside the entry's reveal state and brings its own form, so the page that shows it passes only
	what the entry is. Keeping an entry takes it off the players' wiki at once; allowing it again
	gives them back what they last read, which the sentence above the button says before it is
	pressed.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { EntityVisibility } from '@canonry/db/schema';

	let {
		universeSlug,
		entityId,
		visibility,
		revealed,
		canChange,
		locale
	}: {
		universeSlug: string;
		entityId: string;
		visibility: EntityVisibility;
		/** Whether the players have been shown this entry at some point. */
		revealed: boolean;
		canChange: boolean;
		locale: Locale;
	} = $props();

	let o = $derived(messages(locale).entry.visibility);
	let kept = $derived(visibility === 'gm_only');
	let says = $derived(
		kept ? (revealed ? o.keptRevealed : o.kept) : revealed ? o.revealed : o.revealable
	);

	let pending = $state(false);
	let failed = $state(false);
</script>

<div class="text-body text-ink-2">
	<p>{says}</p>
	{#if canChange}
		<form
			class="mt-2"
			method="POST"
			action="{resolve(`w/${universeSlug}/players`)}?/setVisibility"
			use:enhance={() => {
				pending = true;
				return async ({ result }) => {
					failed = result.type !== 'success';
					await refreshAll();
					pending = false;
				};
			}}
		>
			<input type="hidden" name="entityId" value={entityId} />
			<input type="hidden" name="visibility" value={kept ? 'revealable' : 'gm_only'} />
			<Button type="submit" variant="secondary" size="sm" busy={pending}>
				{kept ? (revealed ? o.giveBack : o.allow) : o.keep}
			</Button>
		</form>
	{/if}
	{#if failed}
		<Notice tone="danger" class="mt-2" role="alert">{o.failed}</Notice>
	{/if}
</div>
