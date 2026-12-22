<script lang="ts">
	/**
	 * "Porta al tavolo" (LOR-1599): declares the place and the session through the table's own
	 * `POST /table/context`, then opens the table. The GM picks the place (it starts on the one
	 * the page knows best) and reads which session is declared before pressing.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import DicesIcon from '@lucide/svelte/icons/dices';
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Combobox } from '#lib/components/ui/combobox/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		places,
		initialPlaceId,
		session,
		workNodeId,
		locale
	}: {
		universeSlug: string;
		places: Array<{ id: string; name: string }>;
		/** Read once: the parent remounts this to start it on another place. */
		initialPlaceId: string | null;
		session: { id: string; name: string } | null;
		/** The scene the table is opened from, which it shows as tonight's. */
		workNodeId?: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).campaign);
	const tControls = $derived(messages(locale).controls);
	const uid = $props.id();

	let placeId = $state<string | null>(untrack(() => initialPlaceId));
	let bringing = $state(false);
	let failure = $state<string | null>(null);

	async function bring() {
		bringing = true;
		failure = null;
		const response = await fetch(`/w/${universeSlug}/table/context`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				placeEntityId: placeId,
				sessionEntityId: session?.id ?? null,
				workNodeId
			})
		});
		if (response.ok) {
			await goto(resolve(`w/${universeSlug}/table`));
			return;
		}
		bringing = false;
		const refused = (await response.json().catch(() => null)) as { message?: string } | null;
		failure = refused?.message ?? t.bringFailed;
	}
</script>

{#if places.length === 0}
	<p class="text-body text-muted">{t.noPlaces}</p>
{:else}
	<div class="flex flex-col gap-2">
		<label for="{uid}-place" class="text-body font-semibold text-ink">{t.where}</label>
		<div class="flex flex-wrap items-center gap-2">
			<Combobox
				id="{uid}-place"
				class="h-11 min-w-0 flex-1 basis-56"
				bind:value={placeId}
				options={places.map((place) => ({ value: place.id, label: place.name }))}
				placeholder={t.pickPlace}
				searchPlaceholder={tControls.search}
				emptyText={tControls.noMatch}
			/>
			<Button type="button" class="h-11" disabled={!placeId} busy={bringing} onclick={bring}>
				<DicesIcon aria-hidden="true" />
				{t.bring}
			</Button>
		</div>
		<p class="text-meta text-muted">{session ? t.declares(session.name) : t.declaresNoSession}</p>
		{#if failure}
			<p class="text-body text-danger" role="alert">{failure}</p>
		{/if}
	</div>
{/if}
