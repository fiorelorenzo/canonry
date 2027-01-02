<script lang="ts">
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	/**
	 * "Porta al tavolo" (LOR-1599): declares the place and the session through the table's own
	 * `POST /table/context`, then opens the table. Both start on what the page knows best, and
	 * the GM can change either: nothing records which session an evening of talk was.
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
		sessions,
		initialSessionId,
		workNodeId,
		workNodeSessionId,
		locale
	}: {
		universeSlug: string;
		places: Array<{ id: string; name: string }>;
		/** Read once: the parent remounts this to start it on another place. */
		initialPlaceId: string | null;
		/** In table order. */
		sessions: Array<{ id: string; name: string; ordinal: number }>;
		initialSessionId: string | null;
		/** The scene the table is opened from, which it shows as tonight's. */
		workNodeId?: string;
		/** When the scene belongs to one session: it goes only if that one is chosen. */
		workNodeSessionId?: string | null;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).sessions);
	const tControls = $derived(messages(locale).controls);
	const noSession = $derived(messages(locale).table.declareContext.noSessionOption);
	const uid = $props.id();

	let placeId = $state<string | null>(untrack(() => initialPlaceId));
	// "No session" is a row of its own, an answer the GM gives on purpose.
	let sessionId = $state(untrack(() => initialSessionId ?? ''));
	const sessionOptions = $derived([
		{ value: '', label: noSession },
		...sessions.map((session) => ({
			value: session.id,
			label: `${session.ordinal}. ${ownSessionName(session.name, locale)}`
		}))
	]);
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
				sessionEntityId: sessionId || null,
				workNodeId:
					workNodeSessionId === undefined || sessionId === workNodeSessionId
						? workNodeId
						: undefined
			})
		}).catch(() => null);
		if (response?.ok) {
			await goto(resolve(`w/${universeSlug}/table`));
			return;
		}
		bringing = false;
		// `null` when the request never got there.
		const refused = (await response?.json().catch(() => null)) as { message?: string } | null;
		failure = refused?.message ?? t.bringFailed;
	}
</script>

{#if places.length === 0}
	<p class="text-body text-muted">{t.noPlaces}</p>
{:else}
	<div class="flex w-full flex-col gap-3">
		<div class="flex flex-wrap gap-3">
			<div class="flex min-w-0 flex-1 basis-56 flex-col gap-1">
				<label for="{uid}-place" class="text-body font-semibold text-ink">{t.where}</label>
				<Combobox
					id="{uid}-place"
					class="h-11 w-full"
					bind:value={placeId}
					options={places.map((place) => ({ value: place.id, label: place.name }))}
					placeholder={t.pickPlace}
					searchPlaceholder={tControls.search}
					emptyText={tControls.noMatch}
				/>
			</div>
			<div class="flex min-w-0 flex-1 basis-56 flex-col gap-1">
				<label for="{uid}-session" class="text-body font-semibold text-ink">{t.whichSession}</label>
				<Combobox
					id="{uid}-session"
					class="h-11 w-full"
					bind:value={sessionId}
					options={sessionOptions}
					placeholder={noSession}
					searchPlaceholder={tControls.search}
					emptyText={tControls.noMatch}
				/>
			</div>
		</div>
		<Button
			type="button"
			class="min-h-13 w-fit px-7 max-sm:w-full"
			disabled={!placeId}
			busy={bringing}
			onclick={bring}
		>
			<DicesIcon aria-hidden="true" />
			{t.bring}
		</Button>
		{#if !sessionId}
			<p class="text-meta text-muted">{t.declaresNoSession}</p>
		{/if}
		{#if failure}
			<p class="text-body text-danger" role="alert">{failure}</p>
		{/if}
	</div>
{/if}
