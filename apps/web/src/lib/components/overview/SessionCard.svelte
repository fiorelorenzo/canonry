<script lang="ts">
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	/** The next session, or the one at the table now, and the way to the table. */
	import PlayIcon from '@lucide/svelte/icons/play';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		slug,
		session,
		locale
	}: {
		slug: string;
		session: {
			state: 'running' | 'next';
			session: { name: string; slug: string; ordinal: number | null } | null;
			placeName?: string | null;
		};
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).universe.index.home);
	const running = $derived(session.state === 'running');
	const tableLabel = $derived(running ? t.backToTable : t.openTable);
	/** A name that already says the number, in any language, is not followed by it again. */
	const number = $derived.by(() => {
		const ordinal = session.session?.ordinal;
		if (!ordinal || new RegExp(`(^|\\D)${ordinal}(\\D|$)`).test(session.session!.name)) return null;
		return t.sessionNumber(ordinal);
	});
</script>

<Card as="section" class="flex items-center gap-4 p-6" data-home="session">
	<div class="min-w-0 flex-1">
		<h2 class="text-body text-muted">{running ? t.tableHeading : t.nextSessionHeading}</h2>
		{#if session.session}
			<a
				href={resolve(`w/${slug}/e/${session.session.slug}`)}
				class="block font-serif text-head break-words hover:underline hover:underline-offset-4"
			>
				{ownSessionName(session.session.name, locale)}
			</a>
		{:else}
			<p class="font-serif text-head">{t.tableRunning}</p>
		{/if}
		{#if number}
			<p class="text-meta text-muted">{number}</p>
		{/if}
		{#if running && session.placeName}
			<p class="text-meta text-muted">{t.tablePlace(session.placeName)}</p>
		{/if}
	</div>
	<Button
		href={resolve(`w/${slug}/table`)}
		class="size-14 rounded-full p-0"
		aria-label={tableLabel}
		title={tableLabel}
	>
		<PlayIcon class="size-5.5" aria-hidden="true" />
	</Button>
</Card>
