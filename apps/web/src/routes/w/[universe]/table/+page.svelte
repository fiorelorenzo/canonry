<script lang="ts">
	/**
	 * "Play": what the GM needs at the table without waiting on a model (LOR-1600). Where the
	 * party is, who is there, what each one knows, sound, and the quick actions, each one tap
	 * away. Everything on the instant lane answers at once; what calls a model (drafting an
	 * NPC, searching by meaning) says so with the Loremaster's face and blocks nothing else.
	 * One column on a phone with the actions under the thumb, two on a wide screen: the people
	 * first, the place, what arrived and the sound beside them. The place's name is the title.
	 *
	 * LOR-2253: nothing here is lost or waits forever when the network drops. A strip says there
	 * is none, a note stays until the server has it, and a dropped search runs again.
	 */
	import { SvelteSet } from 'svelte/reactivity';
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import AmbientPlayer from '#lib/components/audio/AmbientPlayer.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import ActionDock from '#lib/components/table/ActionDock.svelte';
	import DeclareContext from '#lib/components/table/DeclareContext.svelte';
	import InstantSearch from '#lib/components/table/InstantSearch.svelte';
	import { Network } from '#lib/components/table/network.svelte.ts';
	import { NoteOutbox, noteTargets } from '#lib/components/table/note-outbox.svelte.ts';
	import NpcDraft from '#lib/components/table/NpcDraft.svelte';
	import PlaceHeader from '#lib/components/table/PlaceHeader.svelte';
	import PreparedCharacter from '#lib/components/table/PreparedCharacter.svelte';
	import QuickNoteForm from '#lib/components/table/QuickNoteForm.svelte';
	import TableMenu from '#lib/components/table/TableMenu.svelte';
	import { arrivalText, TableNews } from '#lib/components/table/table-news.svelte.ts';
	import { TableSearch } from '#lib/components/table/table-search.svelte.ts';
	import { reachable, tableWrite } from '#lib/components/table/table-write.ts';
	import WhoIsHere from '#lib/components/table/WhoIsHere.svelte';
	import {
		connectTableStream,
		type TableStreamMessage
	} from '#lib/components/table/stream-client.ts';
	import type { EntityRef } from '#lib/components/table/types.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Toast, toast as notify } from '#lib/components/ui/toast/index.ts';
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

	// `data` changes on `refreshAll()` (declaring context, exiting); the stream and the optimistic
	// updates below write on top, and this effect is the "resync from the server" half.
	const news = untrack(() => new TableNews(data));
	$effect(() => news.load(data));
	const context = $derived(news.context);
	const pins = $derived(news.pins);

	const slug = untrack(() => data.universeSlug);
	const network = new Network();
	const search = new TableSearch(slug, network);
	const outbox = new NoteOutbox(
		untrack(() => data.userId),
		slug
	);

	let showDeclareForm = $state(false);
	let showNoteForm = $state(false);
	let npcPending = $state(false);
	let revealing = $state<string | null>(null);
	// The location write settles with its own response, the NPC one later over the stream:
	// two completion signals, two flags.
	let declaringContext = $state(false);
	let locationCreating = $state(false);
	let toast = $state<string | null>(null);
	let sessionEndedBanner = $state<string | null>(null);
	/** Every entry of the world by name, asked for when the note form opens. */
	let entries = $state.raw<EntityRef[]>([]);

	// A note this device kept and the server never had is back on the screen.
	$effect(() => {
		if (untrack(() => outbox.restore())) showNoteForm = true;
		if (!navigator.onLine) network.lost();
	});

	$effect(() => {
		const noteOnScreen = showNoteForm || (!context?.placeEntityId && outbox.draft.failed !== null);
		if (!noteOnScreen || entries.length > 0 || network.offline) return;
		void fetch(`/w/${slug}/table/notes`)
			.then(async (response) => {
				if (response.ok) entries = ((await response.json()) as { entries: EntityRef[] }).entries;
			})
			.catch(() => network.lost());
	});

	/** The arrivals this screen's own reveals will bring. */
	const revealedHere = new SvelteSet<string>();

	function showToast(message: string) {
		toast = message;
		setTimeout(() => {
			if (toast === message) toast = null;
		}, 4000);
	}

	function handleStreamMessage(message: TableStreamMessage) {
		const event = news.apply(message);
		if (!event) return;
		switch (event.kind) {
			case 'refresh':
				resync();
				break;
			case 'ended':
				sessionEndedBanner = t.home.sessionEnded(event.waiting);
				resync();
				break;
			case 'drafting':
				npcPending = true;
				showToast(t.home.draftingNpc);
				break;
			case 'failed':
				npcPending = false;
				showToast(t.home.actionFailed[event.action](event.reason ?? t.home.unknownReason));
				break;
			case 'drafted':
				npcPending = false;
				break;
			case 'arrived':
				if (event.arrival.type === 'draft') npcPending = false;
				// A reveal pressed here says itself, with its Undo.
				if (!revealedHere.delete(event.arrival.key)) showToast(arrivalText(event.arrival, t));
		}
	}

	// Browser-only, hence an effect. `untrack` keeps one `EventSource` for the component's
	// whole life: a new one carries no `Last-Event-ID`, so the server would replay the whole
	// backlog, which `news` ignores as history.
	$effect(() => {
		const stream = connectTableStream(slug, handleStreamMessage);
		return () => stream.close();
	});

	/** Reloads what the page shows, never without a network: a reload that cannot fetch would
	 * leave the browser's own error page where the table was. */
	function resync() {
		if (!network.offline) void refreshAll();
	}

	async function backOnline() {
		if (!(await reachable())) return;
		network.reached();
		if (search.dropped) void search.run();
		resync();
	}

	async function write(path: string, body: unknown) {
		const result = await tableWrite(`/w/${data.universeSlug}/table/${path}`, body);
		if (!result.ok && result.offline) network.lost();
		else network.reached();
		return result;
	}

	/** A write the screen only needs done or not. A refusal is said in the server's own words,
	 * and one that means the screen is behind (409) reloads it. `null` when nothing was done. A
	 * reveal is answered in the app's own toast (`say`): its button may be far from the dock. */
	async function post(
		path: string,
		body: unknown,
		failed?: (reason: string) => string,
		say: (message: string) => void = showToast
	): Promise<Response | null> {
		const result = await write(path, body);
		if (result.ok) return result.response;
		if (result.offline) {
			say(failed ? failed(t.network.reason) : t.network.offline);
			return null;
		}
		say(result.message ?? failed?.(t.home.unknownReason) ?? t.home.unknownReason);
		if (result.status === 409) await refreshAll();
		return null;
	}

	async function declareContext(input: {
		placeEntityId: string | null;
		sessionEntityId: string | null;
	}) {
		declaringContext = true;
		try {
			if (!(await post('context', input))) return;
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
		input: {
			label?: string;
			entityId?: string;
			pictures?: boolean;
			marked?: boolean;
			asked?: string;
		} = {}
	): Promise<boolean> {
		if (!context?.placeEntityId) return false;
		const placeEntityId = context.placeEntityId;
		const target = input.entityId ?? placeEntityId;
		if (kind === 'npc') npcPending = true;
		if (kind === 'location') locationCreating = true;
		if (kind === 'reveal') {
			revealing = target;
			revealedHere.add(`reveal:${target}`);
		}
		try {
			const done = await post(
				'actions',
				{ kind, placeEntityId, ...input },
				t.home.actionFailed[kind],
				kind === 'reveal' ? notify : undefined
			);
			if (!done) {
				if (kind === 'npc') npcPending = false;
				// Nothing was revealed here, so an arrival of it from elsewhere is still news.
				if (kind === 'reveal') revealedHere.delete(`reveal:${target}`);
				return false;
			}
			if (kind === 'location')
				showToast(t.home.savedAsProposal(t.actionLabels.createChildLocation));
			if (kind === 'reveal') {
				const name =
					target === context.placeEntityId
						? (context.placeName ?? '')
						: (pins.find((pin) => pin.entityId === target)?.name ?? '');
				news.markRevealed(target);
				const { undo } = (await done.json()) as { undo: string };
				notify(t.who.revealedToast(name), () => void undoReveal(undo));
				// What was left unticked keeps the entry known in part: the server says which.
				await refreshAll();
			}
			return true;
		} finally {
			if (kind === 'location') locationCreating = false;
			if (kind === 'reveal') revealing = null;
		}
	}

	/** Takes back what a reveal from this screen just gave. */
	async function undoReveal(token: string) {
		const done = await post('actions', { kind: 'undo', token }, undefined, notify);
		if (!done) return;
		notify(messages(data.locale).reveal.undone);
		await refreshAll();
	}

	async function submitNote() {
		const saved = await outbox.send((body) => write('notes', body), {
			offline: t.network.reason,
			refused: t.home.unknownReason
		});
		if (!saved) return;
		showNoteForm = false;
		await refreshAll();
	}

	async function exitTableMode() {
		const done = await post('end', {});
		if (!done) return;
		const { waiting } = (await done.json()) as { waiting: number };
		sessionEndedBanner = t.home.sessionEnded(waiting);
		showNoteForm = false;
		showDeclareForm = false;
		await refreshAll();
	}

	/** The dock's Note, or the note button of one entry. */
	function noteAbout(entityId: string | null) {
		const named = (id: string | null) => targets.find((target) => target.id === id) ?? null;
		outbox.about(named(entityId), named(context?.placeEntityId ?? null));
		showNoteForm = true;
	}

	function cancelNote() {
		outbox.discard();
		showNoteForm = false;
	}

	function focusSearch() {
		const field = document.getElementById('table-instant-search');
		field?.scrollIntoView({ block: 'start' });
		field?.focus({ preventScroll: true });
	}

	const targets = $derived(
		noteTargets(
			context?.placeEntityId
				? {
						id: context.placeEntityId,
						name: context.placeName ?? '',
						slug: '',
						onlyYou: context.placeOnlyYou
					}
				: null,
			data.sessions.find((session) => session.id === context?.sessionEntityId) ?? null,
			pins.map((pin) => ({
				id: pin.entityId,
				name: pin.name,
				slug: pin.slug,
				onlyYou: pin.onlyYou
			})),
			entries
		)
	);
</script>

<Page width="wide" title={t.title} bare>
	<div class="flex flex-col gap-4 md:pb-4">
		{#snippet tableMenu()}
			<TableMenu {theme} locale={data.locale} onToggleTheme={toggleTheme} />
		{/snippet}

		{#if network.offline}
			<Notice role="status" class="sticky top-0 z-20">{t.network.offline}</Notice>
		{/if}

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

		{#snippet noteForm()}
			<QuickNoteForm
				{targets}
				draft={outbox.draft}
				sessionId={context?.sessionEntityId ?? null}
				locale={data.locale}
				pending={outbox.sending}
				onEdit={(change) => outbox.edit(change)}
				onSubmit={submitNote}
				onCancel={cancelNote}
			/>
		{/snippet}

		{#if !context?.placeEntityId}
			<!-- Nothing to play on yet: where the players are is the one thing to say. -->
			<div class="mx-auto flex w-full max-w-measure flex-col gap-4 md:pt-4">
				<div class="flex items-center justify-between gap-3">
					<h1 class="font-display text-page-title text-ink">{t.title}</h1>
					{@render tableMenu()}
				</div>
				{@render declareForm()}
				<p class="text-center text-body text-balance text-muted">{t.home.noContextDeclared}</p>
				<!-- A note the server never had waits here too once the evening is closed. -->
				{#if outbox.draft.failed !== null}
					{@render noteForm()}
				{/if}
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
				tools={tableMenu}
			/>

			{#if showDeclareForm}
				<div class="animate-in duration-change ease-arrive fade-in-0 slide-in-from-top-1">
					{@render declareForm(() => (showDeclareForm = false))}
				</div>
			{/if}
			<InstantSearch universeSlug={data.universeSlug} locale={data.locale} {aiOff} {search} />

			<ActionDock
				universeSlug={data.universeSlug}
				placeId={context.placeEntityId}
				placeSlug={context.placeSlug}
				placeName={context.placeName ?? ''}
				locale={data.locale}
				canReveal={context.sessionEntityId !== null}
				sessionKept={context.sessionOnlyYou}
				revealing={revealing === context.placeEntityId}
				placeKnown={context.placeRevealed && !context.placePartial}
				placeOnlyYou={context.placeOnlyYou}
				{npcPending}
				npcPrice={data.npcPrice}
				locationPending={locationCreating}
				{aiOff}
				noteOpen={showNoteForm}
				noteKey={outbox.draft.targetEntityId}
				onWhoIsThis={focusSearch}
				onNpcHere={() => fireAction('npc')}
				placePartial={context.placePartial}
				placePlot={context.placePlot}
				onReveal={(ticked) => fireAction('reveal', ticked)}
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
					{@render noteForm()}
				{/snippet}
			</ActionDock>

			<div class="flex flex-col gap-4 lg:flex-row lg:items-start">
				<div class="min-w-0 lg:flex-1">
					<section aria-labelledby="table-here-heading">
						<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
							<h2 id="table-here-heading" class="font-display text-head text-ink">
								{t.who.heading}
							</h2>
						</div>
						<WhoIsHere
							{pins}
							universeSlug={data.universeSlug}
							locale={data.locale}
							canReveal={context.sessionEntityId !== null}
							sessionKept={context.sessionOnlyYou}
							{revealing}
							onReveal={(entityId, ticked) => fireAction('reveal', { entityId, ...ticked })}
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
						{#if news.arrivals.length === 0 && !data.preparedCharacterId}
							<p class="text-body text-muted">{t.arrivals.empty}</p>
						{:else}
							<ul class="flex flex-col gap-2" aria-live="polite">
								{#each news.arrivals as arrival (arrival.key)}
									<li class="animate-in duration-change ease-arrive fade-in-0">
										{#if arrival.type === 'draft'}
											<NpcDraft
												draft={arrival.draft}
												scaffold={arrival.scaffold}
												universeSlug={data.universeSlug}
												locale={data.locale}
											/>
										{:else}
											<p class="text-body text-ink-2">{arrivalText(arrival, t)}</p>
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

<svelte:window ononline={backOnline} onoffline={network.lost} />
