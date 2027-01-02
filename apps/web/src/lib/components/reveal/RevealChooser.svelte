<!--
	LOR-1601: the one page on which the GM chooses what players read of an entry: its sentences,
	pictures, names, links and facts, beside what they will read. Nothing goes that is not ticked,
	and each thing they already have can be hidden again on its own (LOR-2272). The preview is the
	server's own reveal, rolled back, drawn with the component `/p` draws with, so it cannot show
	one thing and publish another. It posts to the route that owns `action`, so any page can hold
	it.
-->
<script lang="ts">
	import HoldButton from '#lib/components/desk/HoldButton.svelte';
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import NativeFallback from '#lib/components/ui/native-fallback/native-fallback.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { pointsAt, plainWords, playerAddress } from '@canonry/lang';
	import type { PlayersThing, RevealedDrift, RevealOffer, RevealOfferClaim } from '@canonry/db';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import RevealChanges from '#lib/components/reveal/RevealChanges.svelte';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { ConfirmDialog } from '#lib/components/ui/confirm-dialog/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { postAction } from '#lib/components/entry/post-action.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RevealPreview } from '#lib/server/reveal.ts';

	let {
		universe,
		offer,
		preview: initial,
		drift,
		asked,
		plot,
		locale
	}: {
		universe: { slug: string; name: string };
		offer: RevealOffer;
		/** What players read today. Null for a kept entry. */
		preview: RevealPreview | null;
		/** What a reveal changes in what they already read. */
		drift: RevealedDrift | null;
		/** What the link that led here asks to have ticked. */
		asked: { sentences: string[]; headings: string[]; pictures: string[]; claims: string[] };
		/** LOR-2085: sentences not yet shown that may give the plot away. */
		plot: string[];
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale).reveal);
	let tp = $derived(messages(locale).plot);
	let relationWords = $derived(messages(locale).relationTypeLabel);

	// svelte-ignore state_referenced_locally
	const sentences = new SvelteSet<string>(asked.sentences);
	// svelte-ignore state_referenced_locally
	const claims = new SvelteSet<string>(asked.claims);
	// svelte-ignore state_referenced_locally
	const pictures = new SvelteSet<string>(asked.pictures);
	const names = new SvelteSet<string>();
	/** The GM ticked the name the entry has now. */
	let titleTickedByGm = $state(false);
	/** Titles of the text the GM ticked, and ones they unticked: either beats what their
	 * sentences say. */
	// svelte-ignore state_referenced_locally
	const titlesOn = new SvelteSet<string>(asked.headings);
	const titlesOff = new SvelteSet<string>();
	// svelte-ignore state_referenced_locally
	let sessionId = $state(offer.sessionId ?? '');
	const sessionOptions = $derived([
		{ value: '', label: t.noSession },
		...offer.sessions.map((session) => ({
			value: session.id,
			label: ownSessionName(session.name, locale)
		}))
	]);
	const sessionLabel = $derived(
		sessionOptions.find((option) => option.value === sessionId)?.label ?? t.noSession
	);
	// svelte-ignore state_referenced_locally
	let preview = $state(initial);
	/** The preview on screen is not yet the one of what is ticked. */
	let waiting = $state(false);
	let failure = $state<string | null>(null);
	/** What the last reveal gave, while it can still be undone. */
	let done = $state<{ text: string; token: string; secret?: boolean } | null>(null);
	let pending = $state(false);
	/** The thing whose "Hide" waits for a yes. */
	let hiding = $state<{
		thing: PlayersThing['kind'];
		value: string;
		title: string;
		body: string;
	} | null>(null);

	const viewId = $props.id();
	let base = $derived(resolve(`w/${universe.slug}/players/reveal/${offer.entity.slug}`));
	let links = $derived(offer.claims.filter((claim) => claim.kind === 'relation'));
	let facts = $derived(offer.claims.filter((claim) => claim.kind === 'fact'));
	/** The list a GM ticks from: a sentence that is only a picture is among the pictures. */
	let parts = $derived(
		offer.parts.filter(
			(part) =>
				part.kind === 'heading' ||
				// A secret one is given below, on its own hold.
				(part.fence !== 'gmnote' && (part.fence === null || offer.kept) && part.pictures === null)
		)
	);
	let gmNotes = $derived(
		offer.parts.filter((part) => part.kind === 'sentence' && part.fence === 'gmnote').length
	);
	/** For each title: whether a sentence under it is ticked, whether they read one, and whether
	 * there is none for them to read. */
	let under = $derived.by(() => {
		const found: Record<string, { ticked: boolean; read: boolean; bare: boolean }> = {};
		const above: { level: number; key: string; bare: boolean }[] = [];
		const close = (level: number) => {
			while (above.length && above.at(-1)!.level >= level) {
				const heading = above.pop()!;
				found[heading.key]!.bare ||= heading.bare;
			}
		};
		for (const part of parts) {
			if (part.kind === 'heading') {
				close(part.level);
				above.push({ level: part.level, key: part.key, bare: true });
				found[part.key] ??= { ticked: false, read: false, bare: false };
			} else if (part.fence === null) {
				for (const heading of above) {
					heading.bare = false;
					found[heading.key]!.ticked ||= sentences.has(part.key);
					found[heading.key]!.read ||= part.known;
				}
			}
		}
		close(0);
		return found;
	});
	/** The sentences not yet shown that may give the plot away (LOR-2085): ticked one by one. */
	let marked = $derived(
		new Set(
			parts.flatMap((part) =>
				part.kind === 'sentence' && !part.known && part.fence === null && pointsAt(part.text, plot)
					? [part.key]
					: []
			)
		)
	);
	let markedTicked = $derived([...marked].filter((key) => sentences.has(key)).length);
	/** A title goes with the first sentence ticked under it; one over only what they already read
	 * is never ticked for the GM, since that would tell them something new on its own. */
	const titleTicked = (key: string) =>
		!titlesOff.has(key) && (titlesOn.has(key) || under[key]!.ticked);
	// A bare title alone is not something to reveal of an entry players have no page of.
	const canTitle = (key: string) =>
		under[key]!.ticked ||
		under[key]!.read ||
		(under[key]!.bare && (offer.revealed !== 'none' || sentences.size > 0));
	let titles = $derived([
		...new Set(
			parts.flatMap((part) =>
				part.kind === 'heading' && !part.known && canTitle(part.key) && titleTicked(part.key)
					? [part.key]
					: []
			)
		)
	]);
	let first = $derived(offer.revealed === 'none');
	/** A first reveal takes the entry's name with anything on its page. */
	let nameGoes = $derived(first && sentences.size + titles.length + pictures.size > 0);
	let title = $derived((first || offer.formerName !== null) && titleTickedByGm);
	/** The entry's own name goes with anything on its first page, so it is a thing to tick only
	 * where it is new to them or there is nothing else. */
	let listTitle = $derived(
		offer.formerName !== null ||
			(first && offer.pictures.length === 0 && !parts.some((part) => part.kind === 'sentence'))
	);

	let choice = $derived(
		JSON.stringify({
			sessionId,
			sentences: [...sentences],
			headings: titles,
			claimIds: [...claims],
			imageIds: [...pictures],
			names: [...names],
			title
		})
	);
	let things = $derived.by(() => {
		const tickedLinks = links.filter((claim) => claims.has(claim.claimId)).length;
		return t.things({
			headings: titles.length,
			sentences: sentences.size,
			pictures: pictures.size,
			names: names.size + (offer.formerName !== null && title ? 1 : 0),
			links: tickedLinks,
			facts: claims.size - tickedLinks
		});
	});
	let buttonLabel = $derived(
		things
			? t.revealThings(things) + (markedTicked > 0 ? t.markedToo(markedTicked) : '')
			: title
				? t.revealName
				: preview?.changes
					? t.updateRead
					: t.reveal
	);

	const clear = () => {
		sentences.clear();
		claims.clear();
		pictures.clear();
		names.clear();
		titleTickedByGm = false;
		titlesOn.clear();
		titlesOff.clear();
	};

	/** Ticks everything they do not have but what may give the plot away. It reveals nothing. */
	function tickAll() {
		done = null;
		for (const part of parts) {
			if (part.kind !== 'sentence' || part.fence !== null || part.known) continue;
			if (!marked.has(part.key)) sentences.add(part.key);
		}
		for (const claim of offer.claims) if (!claim.known) claims.add(claim.claimId);
		for (const picture of offer.pictures) if (!picture.known) pictures.add(picture.id);
		for (const alias of offer.otherNames) if (!alias.seen) names.add(alias.text);
		titlesOff.clear();
		titleTickedByGm = true;
	}

	$effect(() => {
		const body = choice;
		// Asked again once a reveal or a hiding has changed what players already read.
		void offer;
		if (offer.kept) return;
		let current = true;
		waiting = true;
		const timer = setTimeout(async () => {
			const response = await fetch(`${base}/preview`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body
			}).catch(() => null);
			if (!current) return;
			if (response?.ok) {
				preview = (await response.json()) as RevealPreview;
				waiting = false;
			} else if (response?.status === 409) {
				failure = t.changed;
				clear();
				await refreshAll();
			} else {
				failure = t.previewFailed;
			}
		}, 200);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	});

	async function undo(token: string) {
		const posted = await postAction('undo', [['token', token]], base);
		if (posted.ok) {
			const secret = done?.secret;
			done = null;
			toast(secret ? t.undoneSecret : t.undone);
			await refreshAll();
		} else {
			toast(t.undoFailed);
		}
	}

	const submitting: SubmitFunction = () => {
		pending = true;
		failure = null;
		done = null;
		const gave = things
			? t.done(things + (markedTicked > 0 ? t.markedToo(markedTicked) : ''))
			: title
				? t.doneName
				: t.updated;
		return async ({ result }) => {
			if (result.type === 'success') {
				const token = String(result.data?.undo);
				done = { text: gave, token };
				clear();
			} else {
				failure =
					result.type === 'failure' && result.data?.outcome === 'changed' ? t.changed : t.failed;
			}
			await refreshAll();
			pending = false;
		};
	};

	/** LOR-2289: one secret sentence, on its own hold. */
	async function give(asked: string) {
		if (pending) return;
		pending = true;
		failure = null;
		done = null;
		const posted = await postAction<{ undo: string; outcome: 'changed' | 'closed' }>(
			'secret',
			[
				['asked', asked],
				['sessionId', sessionId]
			],
			base
		);
		if (posted.ok) done = { text: t.doneSecret, token: posted.data.undo, secret: true };
		else failure = posted.data?.outcome === 'closed' ? t.secretHow : t.changed;
		await refreshAll();
		pending = false;
	}

	const toggle = (set: SvelteSet<string>, value: string) => {
		done = null;
		if (!set.delete(value)) set.add(value);
	};

	const toggleTitle = (key: string) => {
		const [from, to] = titleTicked(key) ? [titlesOn, titlesOff] : [titlesOff, titlesOn];
		done = null;
		from.delete(key);
		to.add(key);
	};

	function askHide(thing: PlayersThing['kind'], value: string, what: string) {
		hiding =
			thing === 'page'
				? {
						thing,
						value,
						title: t.hide.pageTitle(offer.entity.name),
						body: t.hide.pageBody
					}
				: { thing, value, title: t.hide.title, body: t.hide.body(what) };
	}

	/** A sentence as a reader meets it: no link syntax, and a picture said to be one. */
	const said = (text: string) => plainWords(text.replace(/!\[[^\]]*\]\([^)]*\)/g, t.picture));

	const linkWords = (claim: RevealOfferClaim) =>
		`${relationWord(relationWords, claim)} ${claim.otherName}`;

	const claimWords = (claim: RevealOfferClaim) =>
		claim.kind === 'relation' ? linkWords(claim) : plainWords(claim.value ?? '');

	/** The pictures of an entry players have no page of yet are served to its GM only. */
	const mediaUrl = (id: string) => resolve(`w/${universe.slug}/e/${offer.entity.slug}/media/${id}`);

	let shown = $derived.by(() => {
		const view = preview?.view;
		if (!view || view.entity.status !== 'full') return view;
		let { body } = view.entity;
		for (const { id } of view.entity.images) {
			body = body.replaceAll(`](/p/${universe.slug}/media/${id}`, `](${mediaUrl(id)}`);
		}
		return { ...view, entity: { ...view.entity, body } };
	});

	/** The preview is read, not walked through: following a link would lose what is ticked. */
	const holdLinks = (node: HTMLElement) => {
		const hold = (event: MouseEvent) => {
			if (event.target instanceof Element && event.target.closest('a')) event.preventDefault();
		};
		node.addEventListener('click', hold, true);
		return () => node.removeEventListener('click', hold, true);
	};
</script>

{#snippet hideButton(thing: PlayersThing['kind'], value: string, what: string)}
	<Button
		type="button"
		variant="ghost"
		size="sm"
		class="min-h-11"
		aria-label={t.hide.named(what)}
		onclick={() => askHide(thing, value, what)}
	>
		{t.hide.action}
	</Button>
{/snippet}

<!-- What players already have: no box to untick, one press to take it back. -->
{#snippet theirs(
	label: string,
	since: string | null,
	thing: PlayersThing['kind'],
	value: string,
	title?: boolean
)}
	<div
		class={['mt-2 flex items-start gap-3 rounded-lg bg-selected py-1 pr-2 pl-4', title && 'mt-4']}
	>
		<span class={['min-w-0 flex-1 py-2 text-body text-ink', title && 'font-semibold']}>
			<span class="[overflow-wrap:anywhere]">{label}</span>
			<span class="mt-0.5 block text-meta font-normal text-ink-2">{t.known(since)}</span>
		</span>
		{@render hideButton(thing, value, label)}
	</div>
{/snippet}

{#snippet row(
	label: string,
	ticked: boolean,
	change: () => void,
	name: string,
	value: string,
	note?: string,
	title?: boolean,
	held?: boolean,
	warned?: string
)}
	<label
		class={[
			'mt-2 flex items-start gap-3 rounded-lg bg-panel px-4 py-3 has-checked:bg-selected',
			title && 'mt-4'
		]}
	>
		<input
			type="checkbox"
			class="mt-0.5 size-5 shrink-0 accent-ink"
			{name}
			{value}
			checked={ticked}
			disabled={held}
			onchange={change}
			onkeydown={(event) => {
				// Enter would submit the form, which publishes: a row is ticked with Space.
				if (event.key === 'Enter') event.preventDefault();
			}}
		/>
		<span
			class={[
				'min-w-0 flex-1 text-body [overflow-wrap:anywhere] text-ink',
				title && 'font-semibold'
			]}
		>
			{label}
			{#if warned}
				<span class="mt-0.5 block text-meta font-semibold text-warn" data-plot>{warned}</span>
			{/if}
			{#if note}
				<span class="mt-0.5 block text-meta font-normal text-ink-2">{note}</span>
			{/if}
		</span>
	</label>
{/snippet}

<form method="POST" action="{base}?/reveal" use:enhance={submitting}>
	<input type="hidden" name="fingerprint" value={preview?.fingerprint ?? ''} />

	{#if offer.kept}
		<Notice tone="warn">{t.kept}</Notice>
	{:else}
		<!-- A column below `lg`, so the actions can stick to the bottom of the whole of it. -->
		<div
			class="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start"
		>
			<div class="flex min-w-0 flex-col gap-6">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-2 text-body text-ink">
						<label for="{viewId}-session" class="font-semibold">{t.session}</label>
						<div data-js-only>
							<Select.Root type="single" bind:value={sessionId}>
								<Select.Trigger id="{viewId}-session" class="min-w-40">
									{sessionLabel}
								</Select.Trigger>
								<Select.Content>
									{#each sessionOptions as option (option.value)}
										<Select.Item value={option.value} label={option.label}>
											{option.label}
										</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						<NativeFallback
							name="sessionId"
							value={sessionId}
							options={sessionOptions}
							label={t.session}
						/>
					</div>
					<Button type="button" variant="secondary" onclick={tickAll}>{t.tickAll}</Button>
				</div>

				{#if offer.sessions.some((session) => session.id === offer.entity.id)}
					<p class="text-meta text-ink-2">{t.diaryText}</p>
				{:else if sessionId}
					<p class="text-meta text-ink-2">
						{offer.sessions.find((session) => session.id === sessionId)?.kept
							? t.diaryKept
							: t.diaryName}
					</p>
				{/if}

				{#if plot.length > 0}
					<Notice tone="warn">
						<p>{tp.reveal(plot.length)}</p>
						{#if marked.size > 0}
							<p class="mt-1">{t.tickAllLeaves(marked.size)}</p>
						{/if}
					</Notice>
				{/if}

				{#if drift?.fencedSince}
					<Notice tone="warn">{messages(locale).entry.older.fenced}</Notice>
				{/if}

				{#if offer.stale.length > 0}
					<section aria-label={t.stale}>
						<Notice tone="warn">{t.stale}</Notice>
						{#each offer.stale as sentence, index (index)}
							{@render theirs(said(sentence.text), null, 'sentence', sentence.key)}
						{/each}
					</section>
				{/if}

				<section aria-labelledby="{viewId}-sentences">
					<h2 id="{viewId}-sentences" class="font-display text-head text-ink">{t.sentences}</h2>
					{#if !parts.some((part) => part.kind === 'sentence')}
						<p class="mt-2 text-body text-muted">{t.noSentences}</p>
					{/if}
					{#each parts as part, index (index)}
						{#if part.kind === 'heading'}
							{#if part.known}
								{@render theirs(said(part.text), null, 'heading', part.key, true)}
							{:else}
								{@render row(
									said(part.text),
									canTitle(part.key) && titleTicked(part.key),
									() => toggleTitle(part.key),
									'heading',
									part.key,
									t.heading,
									true,
									!canTitle(part.key)
								)}
							{/if}
						{:else if part.fence}
							<div class="mt-2 flex items-start gap-3 rounded-lg bg-panel-2 px-4 py-3">
								<LockIcon aria-hidden="true" class="mt-1 size-4 shrink-0 text-muted" />
								<span class="min-w-0 flex-1 text-body text-ink-2">
									{said(part.text)}
									<span class="mt-0.5 block text-meta text-muted">
										{t.secret}
									</span>
								</span>
							</div>
						{:else if part.known}
							{@render theirs(said(part.text), part.since, 'sentence', part.key)}
						{:else}
							{@render row(
								said(part.text),
								sentences.has(part.key),
								() => toggle(sentences, part.key),
								'sentence',
								part.key,
								undefined,
								false,
								false,
								marked.has(part.key) ? tp.mark : undefined
							)}
						{/if}
					{/each}
					{#if gmNotes > 0}
						<p class="mt-2 px-2 text-meta text-muted">{t.gmNotes(gmNotes)}</p>
					{/if}
				</section>

				{#if offer.secrets.length > 0}
					<section aria-label={t.wasSecret}>
						{#each offer.secrets as secret (secret.asked)}
							<div class="mt-2 rounded-lg bg-panel-2 px-4 py-3" data-secret-row>
								<p class="flex items-center gap-2 text-meta font-semibold text-muted">
									<LockIcon aria-hidden="true" class="size-4 shrink-0" />{t.wasSecret}
								</p>
								<p class="mt-1 text-body break-words whitespace-pre-line text-ink">
									{secret.text.startsWith('|') ? secret.text : said(secret.text)}
								</p>
								<HoldButton
									disabled={pending}
									keyed
									onheld={() => give(secret.asked)}
									class="mt-2 min-h-11"
								>
									{messages(locale).desk.reveal.hold}
								</HoldButton>
							</div>
						{/each}
					</section>
				{/if}

				{#if offer.pictures.length > 0}
					<section aria-labelledby="{viewId}-pictures">
						<h2 id="{viewId}-pictures" class="font-display text-head text-ink">
							{t.pictures.heading}
						</h2>
						<ul class="mt-2 grid gap-2 2xl:grid-cols-2">
							{#each offer.pictures as picture, index (picture.id)}
								{@const label = t.pictures.label(index + 1)}
								<li class="flex items-center rounded-lg bg-panel has-checked:bg-selected">
									<svelte:element
										this={picture.known ? 'div' : 'label'}
										class={[
											'flex min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-4',
											picture.known && 'rounded-lg bg-selected'
										]}
									>
										{#if !picture.known}
											<input
												type="checkbox"
												class="size-5 shrink-0 accent-ink"
												name="picture"
												value={picture.id}
												checked={pictures.has(picture.id)}
												onchange={() => toggle(pictures, picture.id)}
												onkeydown={(event) => {
													if (event.key === 'Enter') event.preventDefault();
												}}
											/>
										{/if}
										<img
											src="{mediaUrl(picture.id)}?size=thumb"
											alt={label}
											class="size-16 shrink-0 rounded-md object-cover"
										/>
										<span class="min-w-0 flex-1 text-body text-ink">
											{label}
											{#if picture.cover}
												<span class="block text-meta text-ink-2">{t.pictures.cover}</span>
											{/if}
											{#if picture.known}
												<span class="block text-meta text-ink-2">{t.known(null)}</span>
											{/if}
										</span>
										{#if picture.known}
											{@render hideButton('picture', picture.id, label)}
										{/if}
									</svelte:element>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if listTitle || offer.otherNames.length > 0}
					<section aria-labelledby="{viewId}-names">
						<h2 id="{viewId}-names" class="font-display text-head text-ink">{t.names.heading}</h2>
						<p class="mt-1 text-meta text-muted">{t.names.why}</p>
						{#if listTitle}
							{@render row(
								offer.entity.name,
								nameGoes || title,
								() => {
									done = null;
									titleTickedByGm = !titleTickedByGm;
								},
								'title',
								'on',
								offer.formerName === null ? t.names.title : t.names.newTitle(offer.formerName),
								false,
								nameGoes,
								offer.nameSeen ? undefined : t.names.unseen
							)}
						{/if}
						{#each offer.otherNames as alias (alias.text)}
							{#if alias.seen}
								{@render theirs(alias.text, null, 'name', alias.text)}
							{:else}
								{@render row(
									alias.text,
									names.has(alias.text),
									() => toggle(names, alias.text),
									'name',
									alias.text,
									undefined,
									false,
									false,
									t.names.unseen
								)}
							{/if}
						{/each}
					</section>
				{/if}

				{#each [{ id: 'links', title: t.links, list: links }, { id: 'facts', title: t.facts, list: facts }] as group (group.id)}
					{#if group.list.length > 0}
						<section aria-labelledby="{viewId}-{group.id}">
							<h2 id="{viewId}-{group.id}" class="font-display text-head text-ink">
								{group.title}
							</h2>
							{#each group.list as claim (claim.claimId)}
								{#if claim.known}
									{@render theirs(claimWords(claim), claim.since, 'claim', claim.claimId)}
								{:else}
									{@render row(
										claimWords(claim),
										claims.has(claim.claimId),
										() => toggle(claims, claim.claimId),
										'claim',
										claim.claimId
									)}
								{/if}
							{/each}
						</section>
					{/if}
				{/each}
				{#if offer.claims.length > 0}
					<p class="text-meta text-muted">{t.claimsNote}</p>
				{/if}

				{#if drift}
					<RevealChanges {drift} {locale} />
				{/if}

				{#if !first}
					<div>
						<Button
							type="button"
							variant="secondary"
							onclick={() => askHide('page', '', offer.entity.name)}
						>
							{t.hide.page}
						</Button>
					</div>
				{/if}
			</div>

			<div class="contents lg:sticky lg:top-4 lg:flex lg:flex-col lg:gap-4">
				<section
					aria-labelledby="{viewId}-preview"
					aria-busy={waiting}
					class="overflow-hidden rounded-surface bg-panel"
				>
					<header class="flex justify-between gap-3 px-5 pt-4 text-meta">
						<h2 id="{viewId}-preview" class="font-semibold text-ink">{t.preview}</h2>
						<span class="text-muted">{t.previewWhere}</span>
					</header>
					<div
						class="overflow-y-auto px-5 pt-3 pb-5 lg:max-h-[calc(100dvh-23rem)]"
						{@attach holdLinks}
					>
						{#if shown}
							<PublicEntryView {universe} view={shown} {locale} {mediaUrl}>
								{#snippet heading()}
									<p class="mb-2 font-display text-head text-ink">{shown.entity.name}</p>
									{#if preview && preview.names.length > 0}
										<p class="mb-2 text-meta text-ink-2">
											{t.previewNames(preview.names.join(', '))}
										</p>
									{/if}
								{/snippet}
							</PublicEntryView>
						{:else}
							<p class="text-body text-muted">{t.previewNothing}</p>
						{/if}
						{#if (!shown || shown.entity.status === 'gap') && preview && preview.claims.length > 0}
							<p class="mt-4 text-body font-semibold text-ink">{t.previewClaims}</p>
							<ul class="list-disc pl-5 text-body text-ink-2">
								{#each preview.claims as claim (claim.claimId)}
									<li>{claimWords(claim)}</li>
								{/each}
							</ul>
						{/if}
					</div>
				</section>
				<!-- Sticks to the foot of a narrow screen. Beside the list it sits under the preview. -->
				<div class="sticky -bottom-4 z-10 flex flex-col gap-2 bg-paper py-3 md:-bottom-8 lg:static">
					{#if failure}
						<Notice tone="danger" role="alert">{failure}</Notice>
					{/if}
					{#if done}
						<Notice tone="ok" role="status">
							{done.text}
							<a
								class="ml-2 underline"
								href={resolve(
									`p/${universe.slug}/${playerAddress(offer.entity.name, offer.entity.id, 32)}`
								)}
								target="_blank"
								rel="noopener"
							>
								{t.see}
							</a>
							<a class="ml-3 underline" href={resolve(`w/${universe.slug}/players`)}>{t.back}</a>
							<button
								type="button"
								class="ml-3 cursor-pointer underline pointer-coarse:min-h-11"
								onclick={() => done && void undo(done.token)}
							>
								{t.undo}
							</button>
						</Notice>
					{/if}
					<p class="text-meta text-muted">{t.immediate}</p>
					<Button type="submit" busy={pending} disabled={waiting || !preview?.changes}>
						{buttonLabel}
					</Button>
				</div>
			</div>
		</div>
	{/if}
</form>

<ConfirmDialog
	bind:open={() => hiding !== null, (open) => !open && (hiding = null)}
	title={hiding?.title ?? ''}
	body={hiding?.body ?? ''}
	confirmLabel={t.hide.confirm}
	action="{base}?/hide"
	fields={{ kind: hiding?.thing ?? '', value: hiding?.value ?? '' }}
	onDone={() => {
		done = null;
		toast(t.hide.done);
	}}
/>
