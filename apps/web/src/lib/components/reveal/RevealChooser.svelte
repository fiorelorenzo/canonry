<!--
	LOR-1601: the GM ticks the titles, sentences, links and facts of one entry that players should
	learn, beside what they will read. The preview is the server's own reveal, rolled back, drawn with the
	component `/p` draws with, so it cannot show one thing and publish another. It posts to the
	route that owns `action`, so any page can hold it.
-->
<script lang="ts">
	import * as Select from '#lib/components/ui/select/index.ts';
	import NativeFallback from '#lib/components/ui/native-fallback/native-fallback.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { pointsAt, stripMentionSyntax, playerAddress } from '@canonry/lang';
	import type { RevealOffer, RevealOfferClaim } from '@canonry/db';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { postAction } from '#lib/components/entry/post-action.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RevealPreview } from '#lib/server/reveal.ts';

	let {
		universe,
		offer,
		preview: initial,
		plot,
		locale
	}: {
		universe: { slug: string; name: string };
		offer: RevealOffer;
		/** What players read today. Null for a kept entry. */
		preview: RevealPreview | null;
		/** LOR-2085: sentences not yet shown that may give the plot away. */
		plot: string[];
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale).reveal);
	let tp = $derived(messages(locale).plot);
	let relationWords = $derived(messages(locale).relationTypeLabel);

	const sentences = new SvelteSet<string>();
	const claims = new SvelteSet<string>();
	/** Titles the GM ticked, and ones they unticked: either beats what their sentences say. */
	const titlesOn = new SvelteSet<string>();
	const titlesOff = new SvelteSet<string>();
	// svelte-ignore state_referenced_locally
	let sessionId = $state(offer.sessionId ?? '');
	const sessionOptions = $derived([
		{ value: '', label: t.noSession },
		...offer.sessions.map((session) => ({ value: session.id, label: session.name }))
	]);
	const sessionLabel = $derived(
		sessionOptions.find((option) => option.value === sessionId)?.label ?? t.noSession
	);
	// svelte-ignore state_referenced_locally
	let preview = $state(initial);
	/** The preview on screen is not yet the one of what is ticked. */
	let waiting = $state(false);
	let failure = $state<string | null>(null);
	let revealed = $state(false);
	let pending = $state(false);

	const viewId = $props.id();
	let entryPage = $derived(resolve(`w/${universe.slug}/e/${offer.entity.slug}`));
	/** LOR-2263: the names are listed when the reveal would give players one they never had. */
	let listNames = $derived(
		offer.otherNames.length > 0 &&
			(!offer.nameSeen || offer.otherNames.some((alias) => !alias.seen))
	);
	/** Each name taken off in this visit, with the entries that still write it and its way back. */
	let removed = $state.raw<
		{ alias: RevealOffer['otherNames'][number]; writers: { name: string; slug: string }[] }[]
	>([]);
	let stillWritten = $derived(
		messages(locale).entry.identity.stillWritten('\u0000').split('\u0000')
	);
	let renaming = $state(false);
	let namesFailed = $state(false);

	/** Takes another name off the entry, or puts it back. */
	async function changeNames(alias: RevealOffer['otherNames'][number], back: boolean) {
		renaming = true;
		const posted = await postAction<{ writers?: { name: string; slug: string }[] }>(
			back ? 'restoreName' : 'forgetName',
			[
				back
					? ['aliases', JSON.stringify([{ text: alias.text, language: alias.language }])]
					: ['name', alias.text]
			],
			entryPage
		);
		namesFailed = !posted.ok;
		if (posted.ok) {
			const rest = removed.filter((each) => each.alias.text !== alias.text);
			removed = back ? rest : [...rest, { alias, writers: posted.data.writers ?? [] }];
		}
		renaming = false;
	}
	let base = $derived(resolve(`w/${universe.slug}/players/reveal/${offer.entity.slug}`));
	let links = $derived(offer.claims.filter((claim) => claim.kind === 'relation'));
	let facts = $derived(offer.claims.filter((claim) => claim.kind === 'fact'));
	let parts = $derived(
		offer.parts.filter((part) => part.kind === 'heading' || part.fence !== 'gmnote')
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
	let choice = $derived(
		JSON.stringify({
			sessionId,
			sentences: [...sentences],
			headings: titles,
			claimIds: [...claims]
		})
	);
	let hasSentences = $derived(parts.some((part) => part.kind === 'sentence'));
	let tickedLinks = $derived(links.filter((claim) => claims.has(claim.claimId)).length);
	let tickedFacts = $derived(claims.size - tickedLinks);
	/** Nothing is ticked and there is a sentence to tick. */
	let untouched = $derived(
		sentences.size + claims.size + titles.length === 0 &&
			parts.some((part) => part.kind === 'sentence' && part.fence === null && !part.known)
	);

	const clear = () => {
		sentences.clear();
		claims.clear();
		titlesOn.clear();
		titlesOff.clear();
	};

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

	const submitting: SubmitFunction = () => {
		pending = true;
		failure = null;
		return async ({ result }) => {
			if (result.type === 'success') {
				revealed = true;
				clear();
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

	const toggleTitle = (key: string) => {
		const [from, to] = titleTicked(key) ? [titlesOn, titlesOff] : [titlesOff, titlesOn];
		revealed = false;
		from.delete(key);
		to.add(key);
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
	value: string,
	title?: boolean,
	held?: boolean,
	warned?: boolean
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
			checked={known !== undefined || ticked}
			disabled={known !== undefined || held}
			onchange={change}
			onkeydown={(event) => {
				// Enter would submit the form, which publishes: a row is ticked with Space.
				if (event.key === 'Enter') event.preventDefault();
			}}
		/>
		<span class={['min-w-0 flex-1 text-body text-ink', title && 'font-semibold']}>
			{label}
			{#if warned}
				<span class="mt-0.5 block text-meta font-semibold text-warn" data-plot>{tp.mark}</span>
			{/if}
			{#if known !== undefined}
				<span class="mt-0.5 block text-meta font-normal text-ink-2">{t.known(known)}</span>
			{:else if title}
				<span class="mt-0.5 block text-meta font-normal text-ink-2">{t.heading}</span>
			{/if}
		</span>
	</label>
{/snippet}

<!-- A form of its own, so pressing Enter in the list below can never mean the whole entry. -->
<form id="{viewId}-whole" method="POST" action="{base}?/revealWhole" use:enhance={submitting}>
	<input type="hidden" name="sessionId" value={sessionId} />
	<input
		type="hidden"
		name="names"
		value={JSON.stringify([offer.entity.name, ...offer.otherNames.map((alias) => alias.text)])}
	/>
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
					<Button type="submit" variant="secondary" form="{viewId}-whole" busy={pending}>
						{t.revealWhole}
					</Button>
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
					<Notice tone="warn">{tp.reveal(plot.length)}</Notice>
				{/if}

				{#if listNames || removed.length > 0}
					<section aria-labelledby="{viewId}-names">
						<h2 id="{viewId}-names" class="font-display text-head text-ink">{t.names.heading}</h2>
						<p class="mt-1 text-meta text-muted">{t.names.why}</p>
						<ul class="mt-2">
							<li class="flex flex-wrap items-center gap-x-2 rounded-lg bg-panel px-4 py-3">
								<span class="text-body font-semibold [overflow-wrap:anywhere] text-ink">
									{offer.entity.name}
								</span>
								<span class="text-meta text-muted">
									{t.names.title}{offer.nameSeen ? '' : `, ${t.names.unseen}`}
								</span>
							</li>
							{#each offer.otherNames as alias (alias.text)}
								<li class="mt-2 flex items-center gap-3 rounded-lg bg-panel py-1 pr-2 pl-4">
									<span class="min-w-0 flex-1 py-2">
										<span class="text-body [overflow-wrap:anywhere] text-ink">{alias.text}</span>
										{#if !alias.seen}
											<span class="ml-2 text-meta font-semibold text-warn">{t.names.unseen}</span>
										{/if}
									</span>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										class="min-h-11"
										disabled={renaming}
										aria-label={t.names.removeNamed(alias.text)}
										onclick={() => void changeNames(alias, false)}
									>
										{t.names.remove}
									</Button>
								</li>
							{/each}
						</ul>
						{#each removed as gone (gone.alias.text)}
							<div class="mt-2 flex flex-wrap items-center gap-2 text-body text-ink" role="status">
								<p class="min-w-0 flex-1">
									{t.names.removed(gone.alias.text)}
									{#if gone.writers.length > 0}
										{stillWritten[0]}{#each gone.writers as writer, index (writer.slug)}{index > 0
												? ', '
												: ''}<a
												class="underline underline-offset-4"
												href={resolve(`w/${universe.slug}/e/${writer.slug}`)}
											>
												{writer.name}
											</a>{/each}{stillWritten[1]}
									{/if}
								</p>
								<Button
									type="button"
									variant="secondary"
									size="sm"
									class="min-h-11"
									disabled={renaming}
									aria-label={t.names.undoNamed(gone.alias.text)}
									onclick={() => void changeNames(gone.alias, true)}
								>
									{t.names.undo}
								</Button>
							</div>
						{/each}
						{#if namesFailed}
							<p class="mt-2 text-meta font-medium text-danger" role="alert">{t.names.failed}</p>
						{/if}
					</section>
				{/if}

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
					<h2 id="{viewId}-sentences" class="font-display text-head text-ink">{t.sentences}</h2>
					{#if !hasSentences}
						<p class="mt-2 text-body text-muted">{t.noSentences}</p>
					{/if}
					{#each parts as part, index (index)}
						{#if part.kind === 'heading'}
							{@render row(
								said(part.text),
								canTitle(part.key) && titleTicked(part.key),
								part.known ? null : undefined,
								() => toggleTitle(part.key),
								'heading',
								part.key,
								true,
								!canTitle(part.key)
							)}
						{:else if part.fence}
							<div class="mt-2 flex items-start gap-3 rounded-lg bg-panel-2 px-4 py-3">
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
								part.key,
								false,
								false,
								!part.known && pointsAt(part.text, plot)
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
							<h2 id="{viewId}-{group.id}" class="font-display text-head text-ink">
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
					class="overflow-hidden rounded-surface bg-panel"
				>
					<header class="flex justify-between gap-3 px-5 pt-4 text-meta">
						<h2 id="{viewId}-preview" class="font-semibold text-ink">{t.preview}</h2>
						<span class="text-muted">{t.previewWhere}</span>
					</header>
					<div class="overflow-y-auto px-5 pt-3 pb-5 lg:max-h-[40vh]" {@attach holdLinks}>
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
				<div class="sticky -bottom-4 z-10 flex flex-col gap-2 bg-paper py-3 md:-bottom-8 lg:static">
					{#if failure}
						<Notice tone="danger" role="alert">{failure}</Notice>
					{/if}
					{#if revealed}
						<Notice tone="ok" role="status">
							{t.done}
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
						</Notice>
					{/if}
					<div>
						<p class="text-body font-semibold text-ink" role="status">
							{untouched
								? t.pickOne
								: t.count(sentences.size, tickedLinks, tickedFacts, titles.length)}
						</p>
						<p class="text-meta text-muted">{t.immediate}</p>
					</div>
					<Button
						type="submit"
						busy={pending}
						disabled={waiting || sentences.size + claims.size + titles.length === 0}
					>
						{t.reveal}
					</Button>
				</div>
			</div>
		</div>
	{/if}
</form>
