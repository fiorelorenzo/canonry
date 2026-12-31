<script lang="ts">
	/**
	 * Where the party is, the page's title, and the two ways out of it: another place, or the
	 * end of the evening. Ending closes the running session for every client at the table, so it asks
	 * first (LOR-1600).
	 */
	import { resolve } from '$app/paths';
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import MapPinnedIcon from '@lucide/svelte/icons/map-pinned';
	import type { Snippet } from 'svelte';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableEntryPath } from '#lib/table-view.ts';

	let {
		universeSlug,
		placeName,
		placeSlug,
		placeOnlyYou,
		sessionName,
		sessionOnlyYou,
		locale,
		onChangePlace,
		onEnd,
		tools
	}: {
		universeSlug: string;
		placeName: string;
		placeSlug: string | null;
		placeOnlyYou: boolean;
		sessionName: string | null;
		sessionOnlyYou: boolean;
		locale: Locale;
		onChangePlace: () => void;
		onEnd: () => Promise<void>;
		/** Beside the name: the screen's own controls. */
		tools: Snippet;
	} = $props();

	const t = $derived(messages(locale).table.header);

	let confirming = $state(false);
	let ending = $state(false);

	async function end() {
		ending = true;
		try {
			await onEnd();
			confirming = false;
		} finally {
			ending = false;
		}
	}
</script>

<div
	class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:gap-x-4"
>
	<KindSymbol kind="place" size="lg" here />
	<div class="min-w-0">
		<h1 class="font-display text-page-title break-words text-ink">
			{#if placeSlug}
				<a
					href={resolve(tableEntryPath(universeSlug, placeSlug))}
					class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
				>
					{placeName}
				</a>
			{:else}
				{placeName}
			{/if}
			{#if placeOnlyYou}
				<OnlyYou {locale} class="ml-1.5 align-middle font-sans" />
			{/if}
		</h1>
		<p class="text-body text-muted">
			{sessionName ? t.session(sessionName) : t.noSession}
			{#if sessionOnlyYou}
				<OnlyYou {locale} class="ml-1.5" />
			{/if}
		</p>
	</div>
	<div class="col-start-3 row-start-1">{@render tools()}</div>
	<div
		class="col-span-full grid grid-cols-2 gap-2 lg:col-span-1 lg:col-start-4 lg:row-start-1 lg:flex"
	>
		<Button type="button" variant="secondary" class="h-12" onclick={onChangePlace}>
			<MapPinnedIcon aria-hidden="true" />
			{t.changePlace}
		</Button>
		<Button
			type="button"
			variant="secondary"
			class="h-12"
			aria-expanded={confirming}
			onclick={() => (confirming = !confirming)}
		>
			<DoorOpenIcon aria-hidden="true" />
			{t.end}
		</Button>
	</div>
</div>

{#if confirming}
	<Notice tone="warn" role="alert">
		<p>{t.endWarning}</p>
		<div class="mt-2 flex flex-wrap gap-2">
			<Button type="button" class="h-11" busy={ending} onclick={end}>{t.confirmEnd}</Button>
			<Button type="button" variant="secondary" class="h-11" onclick={() => (confirming = false)}>
				{t.stay}
			</Button>
		</div>
	</Notice>
{/if}
