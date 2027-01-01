<!--
	LOR-1583: an edit to an entry its players know waits for the GM to reveal it. This says so,
	shows the pictures added since, and leads to the reveal page, which is where anything is
	published (LOR-2272).
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RevealedDrift } from '@canonry/db';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		drift,
		universeSlug,
		locale,
		named = false,
		quiet = false
	}: {
		drift: RevealedDrift;
		universeSlug: string;
		locale: Locale;
		/** Says which entry, for a list of several. */
		named?: boolean;
		/** One line, for the entry's own page. */
		quiet?: boolean;
	} = $props();

	let o = $derived(messages(locale).entry.older);
	let reveal = $derived(resolve(`w/${universeSlug}/players/reveal/${drift.slug}`) + '?update');
	let added = $derived(drift.after.imageIds.filter((id) => !drift.before.imageIds.includes(id)));
</script>

{#snippet pictures()}
	{#if added.length > 0}
		<p class="mt-1">{o.newPictures(added.length)}</p>
		<ul class="mt-1 flex flex-wrap gap-2">
			{#each added as id (id)}
				<li>
					<img
						src="{resolve(`w/${universeSlug}/e/${drift.slug}/media/${id}`)}?size=thumb"
						alt=""
						class="size-16 rounded-md object-cover"
					/>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#if quiet}
	<!-- On the entry's own page it is one line with its action, and no box (LV1). -->
	<div class="text-meta text-ink-2">
		<p>
			{drift.claimsOnly ? o.titleClaims : o.title}
			<InlineLink class="font-semibold whitespace-nowrap" href={reveal}>{o.see}</InlineLink>
		</p>
		{@render pictures()}
		{#if drift.fencedSince}
			<p class="mt-1 font-medium text-warn">{o.fenced}</p>
		{/if}
	</div>
{:else}
	<!-- The GM's own edit waiting on the GM: a plain line, since amber is the Loremaster's (B147). -->
	<ProposalFrame decided={false} byGm class="text-body text-ink-2">
		<p class="font-medium text-ink">
			{#if named}
				<a class="underline" href={resolve(`w/${universeSlug}/e/${drift.slug}`)}>{drift.name}</a>:
			{/if}
			{drift.claimsOnly ? o.titleClaims : o.title}
		</p>
		{@render pictures()}
		{#if drift.fencedSince}
			<Notice tone="warn" class="mt-2">{o.fenced}</Notice>
		{/if}
		<p class="mt-1">
			<InlineLink href={reveal}>{o.see}</InlineLink>
		</p>
	</ProposalFrame>
{/if}
