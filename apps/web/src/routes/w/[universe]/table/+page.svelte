<script lang="ts">
	/**
	 * "Play": what the GM needs at the table without waiting on a model (LOR-1600). Where the
	 * party is, who is there, what each one knows, sound, and the quick actions, each one tap
	 * away. Everything on the instant lane answers at once; what calls a model (drafting an
	 * NPC, searching by meaning) says so with the Loremaster's face and blocks nothing else.
	 * One column on a phone with the actions under the thumb, two on a wide screen: the people
	 * first, the place, what arrived and the sound beside them. The place's name is the title.
	 */
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import AmbientPlayer from '#lib/components/audio/AmbientPlayer.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import ActionDock from '#lib/components/table/ActionDock.svelte';
	import DeclareContext from '#lib/components/table/DeclareContext.svelte';
	import InstantSearch from '#lib/components/table/InstantSearch.svelte';
	import NpcDraft from '#lib/components/table/NpcDraft.svelte';
	import PlaceHeader from '#lib/components/table/PlaceHeader.svelte';
	import PreparedCharacter from '#lib/components/table/PreparedCharacter.svelte';
	import QuickNoteForm from '#lib/components/table/QuickNoteForm.svelte';
	import WhoIsHere from '#lib/components/table/WhoIsHere.svelte';
	import {
		connectTableStream,
		type TableStreamMessage
	} from '#lib/components/table/stream-client.ts';
	import type { ProposalSummary } from '#lib/components/table/types.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Toast } from '#lib/components/ui/toast/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { tableThemeCookie } from '#lib/theme.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).table);
	const aiOff = $derived(data.loremaster?.aiEnabled === false);
	const theme = $derived(shellLayoutState.tableTheme ?? data.tableTheme);

	function toggleTheme() {
		const next = theme === 'dark' ? 'light' : 'dark';
		document.cookie = tableThemeCookie(next);
		shellLayoutState.tableTheme = next;
	}

	let context = $state(data.context);
	let pins = $state(data.pins);
	let pinnedElapsedMs = $state<number | null>(data.pinnedElapsedMs);

	// `data` changes on `refreshAll()` (declaring context, exiting); SSE messages and the
	// optimistic updates below write these too, so they stay `$state` and this effect is only
	// the "resync from the server" half.
	$effect(() => {
		context = data.context;
		pins = data.pins;
		pinnedElapsedMs = data.pinnedElapsedMs;
	});

	let showDeclareForm = $state(false);
	let showNoteForm = $state(false);
	let noteTargetId = $state<string | null>(null);
	let npcPending = $state(false);
	let revealing = $state<string | null>(null);
	// The location write settles with its own response, the NPC one later over the stream:
	// two completion signals, two flags.
	let declaringContext = $state(false);
	let locationCreating = $state(false);
	let noteSubmitting = $state(false);
	let toast = $state<string | null>(null);
	let proposalCount = 0;
	let sessionEndedBanner = $state<string | null>(null);

	interface Arrival {
		id: number;
		text: string;
		draft?: ProposalSummary['draft'];
		scaffold?: boolean;
	}
	/** What landed this session, newest first. */
	let arrivals = $state<Arrival[]>([]);

	/** The stream names an action by a stable id, so the label is this reader's locale. */
	function actionLabel(id: ProposalSummary['via']): string {
		if (id === 'npc-here') return t.actionLabels.npcHere;
		if (id === 'create-child-location') return t.actionLabels.createChildLocation;
		return t.actionLabels.quickNote;
	}

	function showToast(message: string) {
		toast = message;
		setTimeout(() => {
			if (toast === message) toast = null;
		}, 4000);
	}

	function markRevealed(entityId: string) {
		pins = pins.map((pin) =>
			pin.entityId === entityId ? { ...pin, revealed: true, partial: false, plot: [] } : pin
		);
		if (context && context.placeEntityId === entityId) {
			context = { ...context, placeRevealed: true, placePartial: false, placePlot: [] };
		}
	}

	// A new connection replays the backlog. What the first load already reflects is history:
	// it fills the arrivals, without overwriting fresher pins or toasting again.
	const loadedUpTo = untrack(() => data.streamHead);

	function handleStreamMessage(message: TableStreamMessage) {
		const live = message.id > loadedUpTo;
		if (message.type === 'context') {
			// Someone moved the party: the place, the people and the sound all follow.
			if (live) void refreshAll();
		} else if (message.type === 'prepared') {
			if (live) void refreshAll();
		} else if (message.type === 'quick-action') {
			const payload = message.data as {
				action: 'npc-here' | 'create-child-location';
				status?: string;
				reason?: string;
			};
			if (live && payload.status === 'drafting') showToast(t.home.draftingNpc);
			else if (live && payload.status === 'failed')
				showToast(
					t.home.actionFailed[payload.action === 'npc-here' ? 'npc' : 'location'](
						payload.reason ?? t.home.unknownReason
					)
				);
			npcPending = payload.status === 'drafting';
		} else if (message.type === 'proposal') {
			const payload = message.data as ProposalSummary;
			proposalCount += 1;
			npcPending = false;
			const text =
				payload.via === 'quick-note'
					? t.arrivals.noteSaved(payload.targetName ?? actionLabel(payload.via))
					: payload.drafted === 'scaffold'
						? t.home.savedAsProposalScaffold(actionLabel(payload.via))
						: t.home.savedAsProposal(actionLabel(payload.via));
			if (live) showToast(text);
			arrivals = [
				{ id: message.id, text, draft: payload.draft, scaffold: payload.drafted === 'scaffold' },
				...arrivals
			];
		} else if (message.type === 'reveal') {
			const payload = message.data as { entityId: string; name: string; older?: boolean };
			markRevealed(payload.entityId);
			const text = payload.older
				? t.home.revealedOlder(payload.name)
				: t.home.markedRevealed(payload.name, context?.sessionOnlyYou ?? false);
			if (live) showToast(text);
			arrivals = [{ id: message.id, text }, ...arrivals];
		} else if (message.type === 'session-ended' && live) {
			sessionEndedBanner = t.home.sessionEnded(proposalCount);
			void refreshAll();
		}
	}

	// Browser-only, hence an effect. `untrack` keeps one `EventSource` for the component's
	// whole life: a new one carries no `Last-Event-ID`, so the server would replay the whole
	// backlog and every event already shown would double up.
	$effect(() => {
		const stream = connectTableStream(
			untrack(() => data.universeSlug),
			handleStreamMessage
		);
		return () => stream.close();
	});

	/** Every write from this page. A refusal is said in the server's own words, and one that
	 * means the screen is behind (409) reloads it. `null` when nothing was done. */
	async function post(path: string, body: unknown, fallback: string): Promise<Response | null> {
		const response = await fetch(`/w/${data.universeSlug}/table/${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (response.ok) return response;
		const refused = (await response.json().catch(() => null)) as { message?: string } | null;
		showToast(refused?.message ?? fallback);
		if (response.status === 409) await refreshAll();
		return null;
	}

	async function declareContext(input: {
		placeEntityId: string | null;
		sessionEntityId: string | null;
	}) {
		declaringContext = true;
		try {
			if (!(await post('context', input, t.home.unknownReason))) return;
			sessionEndedBanner = null;
			showDeclareForm = false;
			showNoteForm = false;
			await refreshAll();
		} finally {
			declaringContext = false;
		}
	}

	async function fireAction(
		kind: 'npc' | 'location' | 'reveal',
		input: { label?: string; entityId?: string; confirmed?: boolean } = {}
	): Promise<boolean> {
		if (!context?.placeEntityId) return false;
		const placeEntityId = context.placeEntityId;
		const target = input.entityId ?? placeEntityId;
		if (kind === 'npc') npcPending = true;
		if (kind === 'location') locationCreating = true;
		if (kind === 'reveal') revealing = target;
		try {
			const done = await post(
				'actions',
				{ kind, placeEntityId, ...input },
				t.home.actionFailed[kind](t.home.unknownReason)
			);
			if (!done) {
				if (kind === 'npc') npcPending = false;
				return false;
			}
			if (kind === 'location')
				showToast(t.home.savedAsProposal(t.actionLabels.createChildLocation));
			if (kind === 'reveal') markRevealed(target);
			return true;
		} finally {
			if (kind === 'location') locationCreating = false;
			if (kind === 'reveal') revealing = null;
		}
	}

	async function submitNote(input: { targetEntityId: string; note: string }) {
		noteSubmitting = true;
		try {
			const saved = await post('notes', input, t.home.noteSaveFailed);
			showNoteForm = false;
			if (saved) await refreshAll();
		} finally {
			noteSubmitting = false;
		}
	}

	async function exitTableMode() {
		if (!(await post('end', {}, t.home.unknownReason))) return;
		sessionEndedBanner = t.home.sessionEnded(proposalCount);
		showNoteForm = false;
		showDeclareForm = false;
		await refreshAll();
	}

	function noteAbout(entityId: string | null) {
		noteTargetId = entityId;
		showNoteForm = true;
	}

	function focusSearch() {
		const field = document.getElementById('table-instant-search');
		field?.scrollIntoView({ block: 'start' });
		field?.focus({ preventScroll: true });
	}

	const noteTargets = $derived(
		pins
			.map((pin) => ({ id: pin.entityId, name: pin.name, slug: pin.slug, onlyYou: pin.onlyYou }))
			.concat(
				context?.placeEntityId && context.placeName
					? [
							{
								id: context.placeEntityId,
								name: context.placeName,
								slug: '',
								onlyYou: context.placeOnlyYou
							}
						]
					: []
			)
	);
</script>

<Page width="wide" title={t.title} bare>
	<div class="flex flex-col gap-4 md:pb-4">
		{#snippet themeButton()}
			<Button
				type="button"
				variant="secondary"
				size="icon"
				class="size-12"
				aria-label={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
				title={theme === 'dark' ? t.theme.toLight : t.theme.toDark}
				onclick={toggleTheme}
			>
				{#if theme === 'dark'}
					<SunIcon aria-hidden="true" />
				{:else}
					<MoonIcon aria-hidden="true" />
				{/if}
			</Button>
		{/snippet}

		{#if sessionEndedBanner}
			<Notice role="status">{sessionEndedBanner}</Notice>
		{/if}

		{#snippet declareForm(onCancel?: () => void)}
			<DeclareContext
				universeSlug={data.universeSlug}
				places={data.places}
				sessions={data.sessions}
				initialPlaceId={context?.placeEntityId ?? null}
				initialSessionId={context?.sessionEntityId ?? null}
				locale={data.locale}
				pending={declaringContext}
				onDeclare={declareContext}
				{onCancel}
			/>
		{/snippet}

		{#if !context?.placeEntityId}
			<!-- Nothing to play on yet: where the players are is the one thing to say. -->
			<div class="mx-auto flex w-full max-w-measure flex-col gap-4 md:pt-4">
				<div class="flex items-center justify-between gap-3">
					<h1 class="font-display text-page-title text-ink">{t.title}</h1>
					{@render themeButton()}
				</div>
				{@render declareForm()}
				<p class="text-center text-body text-balance text-muted">{t.home.noContextDeclared}</p>
			</div>
			{#if toast}
				<Toast>{toast}</Toast>
			{/if}
		{:else}
			<PlaceHeader
				universeSlug={data.universeSlug}
				placeName={context.placeName ?? ''}
				placeSlug={context.placeSlug}
				placeOnlyYou={context.placeOnlyYou}
				sessionName={context.sessionName}
				sessionOnlyYou={context.sessionOnlyYou}
				locale={data.locale}
				onChangePlace={() => (showDeclareForm = !showDeclareForm)}
				onEnd={exitTableMode}
				tools={themeButton}
			/>

			{#if showDeclareForm}
				<div class="animate-in duration-change ease-arrive fade-in-0 slide-in-from-top-1">
					{@render declareForm(() => (showDeclareForm = false))}
				</div>
			{/if}
			<InstantSearch universeSlug={data.universeSlug} locale={data.locale} {aiOff} />

			<ActionDock
				placeId={context.placeEntityId}
				placeName={context.placeName ?? ''}
				locale={data.locale}
				canReveal={context.sessionEntityId !== null}
				sessionKept={context.sessionOnlyYou}
				revealing={revealing === context.placeEntityId}
				{npcPending}
				locationPending={locationCreating}
				{aiOff}
				noteOpen={showNoteForm}
				noteKey={noteTargetId}
				onWhoIsThis={focusSearch}
				onNpcHere={() => fireAction('npc')}
				placePartial={context.placePartial}
				placePlot={context.placePlot}
				onReveal={(confirmed) => fireAction('reveal', { confirmed })}
				onCreateLocation={(label) => fireAction('location', { label })}
				onToggleNote={() => (showNoteForm ? (showNoteForm = false) : noteAbout(null))}
			>
				{#snippet feedback()}
					{#if toast}
						<Toast>{toast}</Toast>
					{/if}
					{#if npcPending && !aiOff}
						<LoremasterFace
							{...presenceOf(
								{ ...pageSignals(data, null), table: true },
								messages(data.locale).loremaster
							)}
							size={48}
						/>
					{/if}
				{/snippet}
				{#snippet note()}
					<QuickNoteForm
						targets={noteTargets}
						initialTargetId={noteTargetId}
						locale={data.locale}
						pending={noteSubmitting}
						onSubmit={submitNote}
						onCancel={() => (showNoteForm = false)}
					/>
				{/snippet}
			</ActionDock>

			<div class="flex flex-col gap-4 lg:flex-row lg:items-start">
				<div class="min-w-0 lg:flex-1">
					<section aria-labelledby="table-here-heading">
						<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
							<h2 id="table-here-heading" class="font-display text-head text-ink">
								{t.who.heading}
							</h2>
							{#if pinnedElapsedMs !== null}
								<p class="text-meta text-muted">{t.who.foundIn(pinnedElapsedMs)}</p>
							{/if}
						</div>
						<WhoIsHere
							{pins}
							universeSlug={data.universeSlug}
							locale={data.locale}
							canReveal={context.sessionEntityId !== null}
							sessionKept={context.sessionOnlyYou}
							{revealing}
							onReveal={(entityId, confirmed) => fireAction('reveal', { entityId, confirmed })}
							onNote={noteAbout}
						/>
					</section>
				</div>

				<div class="flex flex-col gap-3.5 lg:w-80 lg:flex-none">
					<Card as="section" aria-labelledby="table-place-heading" class="p-5">
						<div class="flex flex-wrap items-center gap-2">
							<h2 id="table-place-heading" class="font-display text-title text-ink">
								{t.place.heading}
							</h2>
							{#if context.placeRevealed}
								<Badge variant="info" icon={EyeIcon}>
									{context.placePartial ? t.who.revealedInPart : t.who.revealed}
								</Badge>
							{/if}
						</div>
						{#if data.placeBrief?.status !== 'withheld'}
							<p class="mt-2 max-w-measure font-serif text-prose text-ink">
								{data.placeBrief?.status === 'ready'
									? (data.placeBrief.text ?? t.brief.missing)
									: t.brief.missing}
							</p>
							{#if data.placeBrief?.status === 'ready' && data.placeBrief.text}
								<Badge variant="lore" class="mt-1">{t.brief.prepared}</Badge>
							{/if}
						{/if}
						{#if data.placeBrief?.status === 'ready' && data.placeBrief.stale}
							<p class="mt-1 text-meta text-muted">{t.brief.mayBeOutdated}</p>
						{/if}
						{#if data.placeContext?.status === 'ready' && data.placeContext.text}
							<h3 class="mt-3 text-body font-semibold text-ink">{t.place.nearby}</h3>
							<p class="mt-1 max-w-measure text-body text-ink-2">{data.placeContext.text}</p>
							{#if data.placeContext.stale}
								<p class="mt-1 text-meta text-muted">{t.brief.mayBeOutdated}</p>
							{/if}
						{/if}
					</Card>

					{#if data.scene}
						<Card as="section" aria-labelledby="table-scene-heading" class="p-5">
							<h2 id="table-scene-heading" class="font-display text-title text-ink">
								{t.scene.heading}
							</h2>
							<a
								href={resolve(
									`w/${data.universeSlug}/works/${data.scene.workSlug}/${data.scene.id}`
								)}
								class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink line-name"
							>
								{data.scene.title}
							</a>
							{#if data.scene.excerpt}
								<p class="max-w-measure text-body text-ink-2">{data.scene.excerpt}</p>
							{/if}
						</Card>
					{/if}

					<Card as="section" aria-labelledby="table-arrivals-heading" class="p-5">
						<h2 id="table-arrivals-heading" class="mb-2 font-display text-title text-ink">
							{t.arrivals.heading}
						</h2>
						{#if data.preparedCharacterId}
							<div class="mb-2">
								{#key data.preparedCharacterId}
									<PreparedCharacter
										place={context.placeName ?? ''}
										universeSlug={data.universeSlug}
										locale={data.locale}
									/>
								{/key}
							</div>
						{/if}
						{#if arrivals.length === 0 && !data.preparedCharacterId}
							<p class="text-body text-muted">{t.arrivals.empty}</p>
						{:else}
							<ul class="flex flex-col gap-2" aria-live="polite">
								{#each arrivals as arrival (arrival.id)}
									<li class="animate-in duration-change ease-arrive fade-in-0">
										{#if arrival.draft}
											<NpcDraft
												draft={arrival.draft}
												scaffold={arrival.scaffold ?? false}
												universeSlug={data.universeSlug}
												locale={data.locale}
											/>
										{:else}
											<p class="text-body text-ink-2">{arrival.text}</p>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</Card>

					<!-- The mixer as it already ships (#69, SPEC 8): a master volume plus per-layer
					     mute and volume, persisted per device and keyed by user id. -->
					<AmbientPlayer
						universeSlug={data.universeSlug}
						userId={data.userId}
						pack={data.ambientPack}
						offer={data.soundOffer}
						placeId={context.placeEntityId}
						locale={data.locale}
					/>
				</div>
			</div>
		{/if}
	</div>
</Page>
