<script lang="ts">
	/**
	 * Issue #158, decision J1: `/u/` is a person, and a person's page is read by somebody who
	 * has no account and may never want one. So it gets the players' wiki's quiet frame,
	 * `PublicShell`, rather than the app shell (`AppShell.svelte` passes through on this
	 * subtree, same as on `/p/`).
	 *
	 * What is in the bar is the product's own name, in words alone (the mark's dots are the
	 * Loremaster's amber), linking to the door page, and nothing
	 * else. A stranger who followed a link here has no other way to find out what they are
	 * looking at, and the profile itself is the page below rather than something to link back
	 * to from its own chrome (which is where `/p/`'s bar puts the world's name, because there
	 * a wiki has more than one page).
	 *
	 * Language, like `/p/`'s, is the visitor's own: `locals.locale` for every path under `/u/`
	 * comes from `Accept-Language` alone (`isPublicReaderPath`, hooks.server.ts), never from
	 * the account the profile is about and never from a cookie set elsewhere on this origin.
	 */
	import { resolve } from '$app/paths';
	import PublicShell from '#lib/components/players/PublicShell.svelte';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<PublicShell>
	{#snippet home()}
		<a
			href={resolve('/')}
			class="font-serif text-title font-semibold text-ink hover:underline hover:underline-offset-4"
		>
			Canonry
		</a>
	{/snippet}
	{@render children()}
</PublicShell>
