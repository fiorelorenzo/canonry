<!--
	LOR-1601: the GM ticks the sentences, links and facts of one entry that players should learn,
	beside what they will read. The preview is the server's own reveal, rolled back, drawn with the
	component `/p` draws with, so it cannot show one thing and publish another. It posts to the
	route that owns `action`, so any page can hold it.
-->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { stripMentionSyntax } from '@canonry/lang';
	import type { RevealOffer, RevealOfferClaim } from '@canonry/db';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RevealPreview } from '#lib/server/reveal.ts';

	let {
		universe,
		offer,
		preview: initial,
		locale
	}: {
		universe: { slug: string; name: string };
		offer: RevealOffer;
		/** What players read today. Null for a kept entry. */
		preview: RevealPreview | null;
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale).reveal);
	let relationWords = $derived(messages(locale).relationTypeLabel);

	const sentences = new SvelteSet<string>();
	const claims = new SvelteSet<string>();
	// svelte-ignore state_referenced_locally
	let sessionId = $state(offer.sessionId ?? '');
	// svelte-ignore state_referenced_locally
	let preview = $state(initial);
	/** The preview on screen is not yet the one of what is ticked. */
	let waiting = $state(false);
	let failure = $state<string | null>(null);
	let revealed = $state(false);
	let pending = $state(false);

	const viewId = $props.id();
	let base = $derived(resolve(`w/${universe.slug}/players/reveal/${offer.entity.slug}`));
	let choice = $derived(
		JSON.stringify({ sessionId, sentences: [...sentences], claimIds: [...claims] })
	);
	let links = $derived(offer.claims.filter((claim) => claim.kind === 'relation'));
	let facts = $derived(offer.claims.filter((claim) => claim.kind === 'fact'));
	let parts = $derived(
		offer.parts.filter((part) => part.kind === 'heading' || part.fence !== 'gmnote')
	);
	let gmNotes = $derived(
		offer.parts.filter((part) => part.kind === 'sentence' && part.fence === 'gmnote').length
	);
	let hasSentences = $derived(parts.some((part) => part.kind === 'sentence'));
	let tickedLinks = $derived(links.filter((claim) => claims.has(claim.claimId)).length);
	let tickedFacts = $derived(claims.size - tickedLinks);

	$effect(() => {
		const body = choice;
		// Asked again once a reveal has changed what players already read.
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
				sentences.clear();
				claims.clear();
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

	const submitting: SubmitFunction = () => {
		pending = true;
		failure = null;
		return async ({ result }) => {
			if (result.type === 'success') {
				revealed = true;
				sentences.clear();
				claims.clear();
			} else {
				failure =
					result.type === 'failure' && result.data?.outcome === 'changed' ? t.changed : t.failed;
			}
			await refreshAll();
			pending = false;
		};
	};

	const toggle = (set: SvelteSet<string>, value: string) => {
		revealed = false;
		if (!set.delete(value)) set.add(value);
	};

	/** A sentence as a reader meets it: no link syntax, and a picture said to be one. */
	const said = (text: string) =>
		stripMentionSyntax(text.replace(/!\[[^\]]*\]\([^)]*\)/g, t.picture));

	const linkWords = (claim: RevealOfferClaim) =>
		`${relationWord(relationWords, claim)} ${claim.otherName}`;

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

{#snippet row(
	label: string,
	ticked: boolean,
	known: string | null | undefined,
	change: () => void,
	name: string,
	value: string
)}
	<label class="flex items-start gap-3 border-b border-line px-2 py-3 has-checked:bg-selected">
		<input
			type="checkbox"
			class="mt-1 size-4 shrink-0 accent-ink"
			{name}
			{value}
			checked={known !== undefined || ticked}
			disabled={known !== undefined}
			onchange={change}
			onkeydown={(event) => {
				// Enter would submit the form, which publishes: a row is ticked with Space.
				if (event.key === 'Enter') event.preventDefault();
			}}
		/>
		<span class="min-w-0 flex-1 text-body text-ink">
			{label}
			{#if known !== undefined}
				<!-- The row takes a tint when ticked, so this line is `ink-2` (#562). -->
				<span class="mt-0.5 block text-meta text-ink-2">{t.known(known)}</span>
			{/if}
		</span>
	</label>
{/snippet}

<!-- A form of its own, so pressing Enter in the list below can never mean the whole entry. -->
<form id="{viewId}-whole" method="POST" action="{base}?/revealWhole" use:enhance={submitting}>
	<input type="hidden" name="sessionId" value={sessionId} />
</form>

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
					<label class="flex items-center gap-2 text-body text-ink">
						<span class="font-semibold">{t.session}</span>
						<select
							name="sessionId"
							bind:value={sessionId}
							class="min-h-10 min-w-0 rounded-md border-[1.5px] border-line-2 bg-field px-2"
						>
							<option value="">{t.noSession}</option>
							{#each offer.sessions as session (session.id)}
								<option value={session.id}>{session.name}</option>
							{/each}
						</select>
					</label>
					<Button type="submit" variant="secondary" form="{viewId}-whole" busy={pending}>
						{t.revealWhole}
					</Button>
				</div>

				{#if offer.stale.length > 0}
					<Notice tone="warn">
						{t.stale}
						<ul class="mt-1 list-disc pl-5">
							{#each offer.stale as sentence, index (index)}
								<li>{said(sentence)}</li>
							{/each}
						</ul>
					</Notice>
				{/if}

				<section aria-labelledby="{viewId}-sentences">
					<h2 id="{viewId}-sentences" class="text-title font-semibold text-ink">{t.sentences}</h2>
					{#if !hasSentences}
						<p class="mt-2 text-body text-muted">{t.noSentences}</p>
					{/if}
					{#each parts as part, index (index)}
						{#if part.kind === 'heading'}
							<h3 class="mt-4 text-body font-semibold text-ink">
								{said(part.text)}
							</h3>
						{:else if part.fence}
							<div class="flex items-start gap-3 border-b border-line bg-panel-2 px-2 py-3">
								<LockIcon aria-hidden="true" class="mt-1 size-4 shrink-0 text-muted" />
								<span class="min-w-0 flex-1 text-body text-ink-2">
									{said(part.text)}
									<span class="mt-0.5 block text-meta text-muted">{t.secret}</span>
								</span>
							</div>
						{:else}
							{@render row(
								said(part.text),
								sentences.has(part.key),
								part.known ? part.since : undefined,
								() => toggle(sentences, part.key),
								'sentence',
								part.key
							)}
						{/if}
					{/each}
					{#if gmNotes > 0}
						<p class="mt-2 px-2 text-meta text-muted">{t.gmNotes(gmNotes)}</p>
					{/if}
				</section>

				{#each [{ id: 'links', title: t.links, list: links }, { id: 'facts', title: t.facts, list: facts }] as group (group.id)}
					{#if group.list.length > 0}
						<section aria-labelledby="{viewId}-{group.id}">
							<h2 id="{viewId}-{group.id}" class="text-title font-semibold text-ink">
								{group.title}
							</h2>
							{#each group.list as claim (claim.claimId)}
								{@render row(
									claim.kind === 'relation'
										? linkWords(claim)
										: stripMentionSyntax(claim.value ?? ''),
									claims.has(claim.claimId),
									claim.known ? claim.since : undefined,
									() => toggle(claims, claim.claimId),
									'claim',
									claim.claimId
								)}
							{/each}
						</section>
					{/if}
				{/each}
				{#if offer.claims.length > 0}
					<p class="text-meta text-muted">{t.claimsNote}</p>
				{/if}
				<p class="text-meta text-muted">{t.media}</p>
			</div>

			<div
				class="contents lg:sticky lg:top-[calc(var(--page-band-h,0px)+1rem)] lg:flex lg:flex-col lg:gap-4"
			>
				<section
					aria-labelledby="{viewId}-preview"
					aria-busy={waiting}
					class="overflow-hidden rounded-lg border-[1.5px] border-ink"
				>
					<header class="flex justify-between gap-3 border-b border-line px-4 py-2 text-meta">
						<h2 id="{viewId}-preview" class="font-semibold text-ink">{t.preview}</h2>
						<span class="text-muted">{t.previewWhere}</span>
					</header>
					<div class="overflow-y-auto p-4 lg:max-h-[40vh]" {@attach holdLinks}>
						{#if shown}
							<p class="mb-2 font-display text-head text-ink">{shown.entity.name}</p>
							<PublicEntryView {universe} view={shown} {locale} {mediaUrl} />
							{#if shown.entity.status === 'gap' && preview && preview.claims.length > 0}
								<p class="mt-4 text-body font-semibold text-ink">{t.previewClaims}</p>
								<ul class="list-disc pl-5 text-body text-ink-2">
									{#each preview.claims as claim (claim.claimId)}
										<li>
											{claim.kind === 'relation'
												? linkWords(claim)
												: stripMentionSyntax(claim.value ?? '')}
										</li>
									{/each}
								</ul>
							{/if}
						{/if}
					</div>
				</section>
				<!-- Sticks to the foot of a narrow screen. Beside the list it sits under the preview,
				     clear of the Loremaster's pill, which floats over the foot of a wide one. -->
				<div
					class="sticky -bottom-4 z-10 flex flex-col gap-2 border-t-[1.5px] border-ink bg-paper py-3 md:-bottom-8 lg:static"
				>
					{#if failure}
						<Notice tone="danger" role="alert">{failure}</Notice>
					{/if}
					{#if revealed}
						<Notice tone="ok" role="status">
							{t.done}
							<a
								class="ml-2 underline"
								href={resolve(`p/${universe.slug}/${offer.entity.slug}`)}
								target="_blank"
								rel="noopener"
							>
								{t.see}
							</a>
							<a class="ml-3 underline" href={resolve(`w/${universe.slug}/players`)}>{t.back}</a>
						</Notice>
					{/if}
					<div>
						<p class="text-body font-semibold text-ink" role="status">
							{t.count(sentences.size, tickedLinks, tickedFacts)}
						</p>
						<p class="text-meta text-muted">{t.immediate}</p>
					</div>
					<Button
						type="submit"
						busy={pending}
						disabled={waiting || sentences.size + claims.size === 0}
					>
						{t.reveal}
					</Button>
				</div>
			</div>
		</div>
	{/if}
</form>
