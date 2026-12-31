<script lang="ts">
	/**
	 * LOR-1895: "Only you" on one link or fact of an entry. A link the GM keeps never reaches the
	 * table or the players. One made before the question existed, with no sentence to judge it
	 * by, stays off the table until answered.
	 */
	import { enhance } from '$app/forms';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		claimIds,
		onlyYou,
		unanswered,
		line,
		locale
	}: {
		claimIds: string[];
		onlyYou: boolean;
		unanswered: boolean;
		/** What the row says, for the buttons' names. */
		line: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).entry.mark);

	let failed = $state(false);
</script>

<form
	method="POST"
	action="?/setOnlyYou"
	class="flex flex-wrap items-center gap-x-2"
	use:enhance={() => {
		failed = false;
		return async ({ result, update }) => {
			if (result.type === 'success') await update({ reset: false });
			else failed = true;
		};
	}}
>
	{#each claimIds as id (id)}
		<input type="hidden" name="claimId" value={id} />
	{/each}
	{#if onlyYou}
		<Badge icon={LockIcon}>{t.keep}</Badge>
		<Button
			type="submit"
			name="onlyYou"
			value="false"
			variant="ghost"
			size="sm"
			class="min-h-11 text-meta text-muted"
			aria-label={t.allowFor(line)}
		>
			{t.allow}
		</Button>
	{:else}
		{#if unanswered}
			<span class="text-meta text-warn">{t.unanswered}</span>
			<Button
				type="submit"
				name="onlyYou"
				value="false"
				variant="secondary"
				size="sm"
				class="min-h-11 text-meta"
				aria-label={t.notSecretFor(line)}
			>
				{t.notSecret}
			</Button>
		{/if}
		<!-- Words and no lock: a closed lock is what is already kept, never what can be. -->
		<Button
			type="submit"
			name="onlyYou"
			value="true"
			variant="ghost"
			size="sm"
			class="min-h-11 text-meta text-muted"
			aria-label={t.keepFor(line)}
		>
			{t.keep}
		</Button>
	{/if}
	{#if failed}
		<span class="text-meta text-danger" role="alert">{t.failed}</span>
	{/if}
</form>
