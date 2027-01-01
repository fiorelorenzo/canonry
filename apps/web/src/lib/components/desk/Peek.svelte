<!--
	LOR-2283: an entry or a rules page read at the desk, without leaving it. Text in a secret
	block, and everything of an entry only the GM sees, waits for a press; a covered screen shows
	what the players read and nothing else.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import CloseIcon from '@lucide/svelte/icons/x';
	import EntryProse from '#lib/components/entry/EntryProse.svelte';
	import RulesText from '#lib/components/rules/RulesText.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { openText, type IndexedEntry, type WorldIndex } from '#lib/desk/world.ts';
	import Avatar from './Avatar.svelte';
	import Status from './Status.svelte';

	let {
		slug,
		index,
		entry,
		page,
		safe,
		present,
		placeId,
		locale,
		onopen,
		onclose,
		onpresence,
		ongo,
		onnote,
		onreveal,
		onhide
	}: {
		slug: string;
		index: WorldIndex;
		entry: IndexedEntry | null;
		/** A rules page, when no entry is open. */
		page: string | null;
		safe: boolean;
		present: readonly string[];
		placeId: string | null;
		locale: Locale;
		onopen: (id: string) => void;
		onclose: () => void;
		onpresence: (id: string, present: boolean) => void;
		ongo: (id: string) => void;
		onnote: (id: string) => void;
		onreveal: (id: string) => void;
		onhide: (id: string) => void;
	} = $props();

	const t = $derived(messages(locale).desk.peek);
	const rules = $derived(page ? index.world.rules.find((one) => one.id === page) : undefined);
	let secrets = $state(false);
	let rulesShown = $state(false);
	$effect.pre(() => {
		void entry?.id;
		void page;
		secrets = false;
		rulesShown = false;
	});

	const body = $derived.by(() => {
		if (!entry) return '';
		if (safe) return entry.playersText ?? '';
		if (secrets) return entry.body;
		return entry.onlyYou ? '' : openText(entry.body);
	});
	const holds = $derived(
		!!entry && !safe && (entry.onlyYou || openText(entry.body).trim() !== entry.body.trim())
	);
	const links = $derived.by(() => {
		if (!entry) return [];
		return (index.ties.get(entry.id) ?? []).flatMap((tie) => {
			const other = index.byId.get(tie.other);
			if (!other || (tie.secret && !secrets)) return [];
			if (safe && (other.players === 'none' || entry.players === 'none' || tie.secret)) return [];
			if (other.onlyYou && !secrets) return [];
			return [{ label: tie.label, mark: tie.mark, other }];
		});
	});
	const targets = $derived(
		index.entries.map((one) => ({
			name: one.name,
			slug: one.slug,
			aliases: one.aliases.map((text) => ({ text, language: null }))
		}))
	);

	/** A link to another entry opens it here. */
	function follow(event: MouseEvent) {
		const link = (event.target as Element).closest('a');
		const found = link && /\/table\/e\/([^/?#]+)/.exec(link.getAttribute('href') ?? '');
		if (!found) return;
		event.preventDefault();
		const other = index.bySlug.get(decodeURIComponent(found[1]));
		if (other && (!safe || other.players !== 'none')) onopen(other.id);
	}
</script>

<article class="flex max-h-[min(34rem,62dvh)] flex-col gap-3 overflow-y-auto p-4 md:p-5" data-peek>
	{#if entry}
		<header class="flex items-start gap-4">
			<Avatar {slug} {entry} {safe} symbol="lg" class="h-28 w-22 rounded-lg" />
			<div class="min-w-0 flex-1">
				<h2 class="font-display text-head break-words text-ink">
					{safe ? entry.playersName : entry.name}
				</h2>
				<Status {entry} {locale} />
				{#if !safe && entry.aliases.length}
					<p class="text-meta text-muted">{entry.aliases.join(' · ')}</p>
				{/if}
			</div>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="shrink-0"
				aria-label={t.close}
				title={t.close}
				onclick={onclose}
			>
				<CloseIcon aria-hidden="true" class="size-5" />
			</Button>
		</header>
		<div class="flex flex-wrap gap-2">
			{#if entry.kind === 'place'}
				{#if entry.id !== placeId}
					<Button type="button" class="min-h-11" onclick={() => ongo(entry.id)}>{t.go}</Button>
				{/if}
			{:else if entry.kind !== 'session'}
				<Button
					type="button"
					class="min-h-11"
					onclick={() => onpresence(entry.id, !present.includes(entry.id))}
				>
					{present.includes(entry.id) ? t.leave : t.enter}
				</Button>
			{/if}
			<Button type="button" variant="secondary" class="min-h-11" onclick={() => onnote(entry.id)}>
				{t.note}
			</Button>
			{#if !safe && !entry.onlyYou && entry.players !== 'whole'}
				<Button
					type="button"
					variant="secondary"
					class="min-h-11"
					onclick={() => onreveal(entry.id)}
				>
					{messages(locale).desk.room.reveal}
				</Button>
			{/if}
			{#if entry.players !== 'none'}
				<Button type="button" variant="secondary" class="min-h-11" onclick={() => onhide(entry.id)}>
					{messages(locale).desk.room.hide}
				</Button>
			{/if}
		</div>
		{#if safe}
			<p class="text-meta text-muted">{t.covered}</p>
		{/if}
		{#if body.trim()}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div onclick={follow} class="max-w-measure">
				<EntryProse {body} universeSlug={slug} mentionTargets={targets} surface="table" {locale} />
			</div>
		{:else if safe}
			<p class="text-body text-muted">{t.notKnown}</p>
		{/if}
		{#if !safe && entry.players === 'part' && entry.playersText && !secrets}
			<div class="rounded-lg bg-panel px-4 py-3">
				<p class="text-meta font-semibold text-muted">{t.playersRead}</p>
				<p class="font-serif text-prose text-ink">{entry.playersText}</p>
			</div>
		{/if}
		{#if holds}
			<Button
				type="button"
				variant="secondary"
				class="min-h-11 self-start"
				onclick={() => (secrets = !secrets)}
			>
				{secrets ? t.hideSecrets : t.secrets}
			</Button>
		{/if}
		{#if links.length}
			<ul class="flex flex-wrap gap-2" aria-label={t.links}>
				{#each links as link, i (i)}
					<li>
						<Button
							type="button"
							variant="secondary"
							class="min-h-11 gap-2 font-normal"
							onclick={() => onopen(link.other.id)}
						>
							<span class={['text-muted', link.mark === 'derived' && 'line-derived']}>
								{link.label}{link.mark ? ` (${messages(locale).table.who[link.mark]})` : ''}
							</span>
							<span class="font-semibold">{safe ? link.other.playersName : link.other.name}</span>
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if !safe}
			<p class="text-meta">
				<a
					class="inline-flex min-h-11 items-center text-muted underline underline-offset-4"
					href={resolve(`w/${slug}/e/${entry.slug}`)}
				>
					{t.open}
				</a>
			</p>
		{/if}
	{:else if rules}
		<header class="flex items-start gap-3">
			<h2 class="min-w-0 flex-1 font-display text-head text-ink">{rules.title}</h2>
			<Button type="button" variant="ghost" size="icon" aria-label={t.close} onclick={onclose}>
				<CloseIcon aria-hidden="true" class="size-5" />
			</Button>
		</header>
		{#if safe && !rulesShown}
			<p class="text-body text-muted">{t.covered}</p>
			<Button
				type="button"
				variant="secondary"
				class="min-h-11 self-start"
				onclick={() => (rulesShown = true)}
			>
				{t.secrets}
			</Button>
		{:else}
			<RulesText body={rules.body} {locale} />
		{/if}
	{/if}
</article>
