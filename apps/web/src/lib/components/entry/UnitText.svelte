<script lang="ts">
	/** One unit of a diff as the entry draws it: a picture as itself, a list item with its
	 * bullet, its words otherwise. */
	import type { Snippet } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isOurs } from '../proposals/proseDiff.ts';
	import Addresses from './Addresses.svelte';

	let {
		row,
		removed = false,
		locale,
		children
	}: {
		row: { picture?: string; item?: true; addresses?: { was: string[]; now: string[] } };
		locale: Locale;
		removed?: boolean;
		children: Snippet;
	} = $props();
</script>

{#if row.picture && isOurs(row.picture)}
	<img
		src={row.picture}
		alt=""
		loading="lazy"
		class={['my-1 block max-h-40 max-w-full rounded-md', removed && 'opacity-40']}
	/>
{:else if row.picture}
	<!-- A picture from elsewhere is never fetched by looking at a change. -->
	<span class={['block break-all', removed && 'line-through']} data-outside-picture>
		{messages(locale).proposals.diffCard.pictureFrom(row.picture)}
	</span>
{:else}
	{#if row.item}<span aria-hidden="true">&bull; </span>{/if}{@render children()}
{/if}
{#if row.addresses}<Addresses addresses={row.addresses} />{/if}
