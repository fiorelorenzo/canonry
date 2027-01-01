<script lang="ts">
	/** Deleting this entry (LOR-1319): what goes, what the entries that mention it will be asked,
	 * a copy first, and one button. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const t = $derived(messages(data.locale).entry.deletion);
	let deleting = $state(false);

	// What this entry has, and nothing it has none of.
	const goes = $derived(
		[
			t.history,
			data.impact.claims > 0 && t.claims(data.impact.claims),
			data.impact.pictures > 0 && t.pictures(data.impact.pictures),
			data.impact.scenes > 0 && t.scenes(data.impact.scenes),
			data.impact.revealed && t.players
		].filter((line) => typeof line === 'string')
	);
</script>

<svelte:head>
	<title>{tabTitle(t.title(data.entry.name), data.current.name)}</title>
</svelte:head>

<Page width="reading" title={t.title(data.entry.name)}>
	<div class="rounded-surface bg-panel p-6">
		<p class="text-body font-semibold text-ink">{t.goes}</p>
		<ul class="mt-2 list-disc pl-5 text-body text-ink-2">
			{#each goes as item (item)}
				<li>{item}</li>
			{/each}
		</ul>
		{#if data.impact.sessionOrdinal !== null}
			<p class="mt-4 text-body text-ink">
				{data.impact.latestForPlayers
					? t.latestSession(data.impact.sessionOrdinal)
					: t.session(data.impact.sessionOrdinal)}
			</p>
		{/if}
		<p class="mt-4 text-body text-ink">
			{data.impact.mentioning.length === 0
				? t.noMentions
				: t.mentions(data.impact.mentioning.length)}
		</p>
		{#if data.impact.mentioning.length > 0}
			<ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-body">
				{#each data.impact.mentioning as mentioning (mentioning.slug)}
					<li>
						<InlineLink href={resolve(`w/${data.current.slug}/e/${mentioning.slug}`)}>
							{mentioning.name}
						</InlineLink>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="mt-4 text-body text-ink-2">
			{t.copyFirst}
			<InlineLink href={resolve(`w/${data.current.slug}/settings/export`)}>
				{messages(data.locale).universe.settings.deletion.exportLink}
			</InlineLink>
		</p>
		{#if form?.error || data.impact.importRunning}
			<Notice tone="warn" class="mt-4" role="alert">{form?.error ?? t.importRunning}</Notice>
		{/if}
		<form
			method="POST"
			action="?/delete"
			class="mt-4 flex flex-wrap items-center gap-3"
			use:enhance={() => {
				deleting = true;
				return async ({ update }) => {
					await update();
					deleting = false;
				};
			}}
		>
			{#if !data.impact.importRunning}
				<Button type="submit" variant="destructive" busy={deleting} busyLabel={t.deleting}>
					{t.confirm(data.entry.name)}
				</Button>
			{/if}
			<Button variant="secondary" href={resolve(`w/${data.current.slug}/e/${data.entry.slug}`)}>
				{t.cancel}
			</Button>
		</form>
	</div>
</Page>
