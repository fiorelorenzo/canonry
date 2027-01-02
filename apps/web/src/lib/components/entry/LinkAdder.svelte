<script lang="ts" module>
	/** A verb a link added by hand may take, with the kinds its two ends admit. */
	export interface LinkVerb {
		id: string;
		/** One of the universe's own. */
		own: boolean;
		key: string;
		label: string;
		inverseLabel: string;
		labels: Record<string, { label: string; inverseLabel: string }> | null;
		symmetric: boolean;
		allowedFrom: string[];
		allowedTo: string[];
	}
</script>

<script lang="ts">
	/**
	 * LOR-2263: a link written by hand: the other entry by search, then what joins the two, the
	 * verbs their kinds admit first. With `replace` it corrects a link read from a text: the old
	 * one goes and the new one is written in one step.
	 */
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { SvelteMap } from 'svelte/reactivity';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { Combobox, type ComboboxOption } from '#lib/components/ui/combobox/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { postAction } from './post-action.ts';
	import type { LinkChange } from '@canonry/db';

	let {
		universeSlug,
		entrySlug,
		entryKind,
		verbs,
		locale,
		replace,
		onDone,
		onCancel
	}: {
		universeSlug: string;
		entrySlug: string;
		entryKind: string;
		verbs: LinkVerb[];
		locale: Locale;
		replace?: {
			claimIds: string[];
			slug: string;
			key: string;
			direction: 'from' | 'to';
			onlyYou: boolean;
		};
		/** The change made, and the new link as its row says it. */
		onDone: (change: LinkChange, link: string) => void;
		onCancel: () => void;
	} = $props();
	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();

	let targets = $state.raw<{ slug: string; name: string; type: string; aliases: string[] }[]>([]);
	let other = $state<string | null>(null);
	let verb = $state<string | null>(null);
	// svelte-ignore state_referenced_locally
	let onlyYou = $state(replace?.onlyYou ?? false);
	/** What is corrected is off a shared screen, so the new link is the GM's whatever is ticked. */
	let hidden = $state(false);
	let saving = $state(false);
	let failure = $state<string | null>(null);
	let form = $state<HTMLFormElement | null>(null);

	onMount(async () => {
		void tick().then(() => form?.querySelector<HTMLElement>('button')?.focus());
		if (replace) other = replace.slug;
		try {
			const asked = new URLSearchParams(replace?.claimIds.map((id) => ['claim', id]) ?? []);
			const response = await fetch(`${resolve(`w/${universeSlug}/e/${entrySlug}/links`)}?${asked}`);
			if (!response.ok) throw new Error(response.statusText);
			const answer: { targets: typeof targets; hidden: boolean } = await response.json();
			({ targets, hidden } = answer);
		} catch {
			failure = t.entry.links.failed;
		}
		if (replace) {
			const was = verbs.find((each) => each.key === replace.key);
			if (was) verb = `${was.id}:${was.symmetric ? 'from' : replace.direction}`;
		}
	});

	let options = $derived<ComboboxOption[]>(
		targets.map((each) => ({
			value: each.slug,
			label: each.name,
			hint: kinds().label(each.type, t.proposals.diffCard.entityTypeLabel),
			keywords: each.aliases
		}))
	);
	let chosen = $derived(targets.find((each) => each.slug === other));

	/** What people write most between two entries, first to last. */
	const COMMON = [
		'lives_in',
		'works_at',
		'keeps',
		'born_in',
		'died_in',
		'located_in',
		'owns',
		'member_of',
		'ally_of',
		'parent_of'
	];
	const rank = (each: LinkVerb) => {
		if (each.own) return -1;
		const at = COMMON.indexOf(each.key);
		return at < 0 ? COMMON.length : at;
	};

	/** Every verb the two kinds admit, as this entry would say it. A word two predicates share is
	 * offered once, the universe's own first. */
	let offered = $derived.by(() => {
		const fitting = new SvelteMap<string, string>();
		for (const each of [...verbs].sort((a, b) => rank(a) - rank(b))) {
			for (const direction of each.symmetric ? (['from'] as const) : (['from', 'to'] as const)) {
				const [mine, theirs] =
					direction === 'from'
						? [each.allowedFrom, each.allowedTo]
						: [each.allowedTo, each.allowedFrom];
				if (!kinds().admits(mine, entryKind)) continue;
				if (chosen && !kinds().admits(theirs, chosen.type)) continue;
				const word = relationWord(t.relationTypeLabel, {
					key: each.key,
					direction,
					label:
						each.labels?.[locale]?.[direction === 'from' ? 'label' : 'inverseLabel'] ??
						(direction === 'from' ? each.label : each.inverseLabel)
				});
				if (!fitting.has(word)) fitting.set(word, `${each.id}:${direction}`);
			}
		}
		return [...fitting].map(([word, value]) => ({ word, value }));
	});
	let word = $derived(offered.find((each) => each.value === verb)?.word);

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (saving || !chosen || !word) return;
		saving = true;
		failure = null;
		const link = `${word} ${chosen.name}`;
		const posted = await postAction<{ links: LinkChange; linkError: string }>('changeLinks', [
			['verb', verb!],
			['other', chosen.slug],
			['onlyYou', String(onlyYou)],
			...(replace?.claimIds.map((id) => ['claimId', id] as const) ?? [])
		]);
		saving = false;
		if (posted.ok) onDone(posted.data.links, link);
		else failure = posted.data?.linkError ?? t.entry.links.failed;
	}
</script>

<!-- Escape is the Cancel button's key, heard from whichever control has the focus. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	bind:this={form}
	class="mt-3 space-y-3 rounded-lg bg-panel-2 p-3"
	aria-label={replace ? t.entry.links.correct : t.entry.links.add}
	onsubmit={(event) => void submit(event)}
	onkeydown={(event) => {
		if (event.key === 'Escape' && !event.defaultPrevented) onCancel();
	}}
>
	<Combobox
		bind:value={other}
		{options}
		placeholder={t.entry.links.withWhom}
		searchPlaceholder={t.entry.links.search}
		emptyText={t.entry.links.noMatch}
		ariaLabel={t.entry.links.withWhom}
	/>
	<div class="flex flex-wrap gap-2" role="group" aria-label={t.entry.links.verb}>
		{#each offered as each (each.value)}
			<Chip
				class="min-h-9"
				selected={verb === each.value}
				aria-pressed={verb === each.value}
				onclick={() => (verb = each.value)}
			>
				{each.word}
			</Chip>
		{/each}
		<Button
			href="{resolve(`w/${universeSlug}/settings/relations`)}?new"
			variant="ghost"
			size="sm"
			class="min-h-9"
		>
			{t.entry.links.newType}
		</Button>
	</div>
	{#if failure}
		<p class="text-meta font-medium text-danger" role="alert">{failure}</p>
	{/if}
	<div class="flex flex-wrap items-center justify-end gap-2">
		<label class="mr-auto flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink">
			<input
				type="checkbox"
				class="size-5 accent-ink"
				checked={hidden || onlyYou}
				disabled={hidden}
				onchange={(event) => (onlyYou = event.currentTarget.checked)}
			/>
			{t.entry.mark.keep}
		</label>
		{#if hidden}
			<p class="basis-full text-meta text-muted">{t.entry.links.wasHidden}</p>
		{/if}
		<Button type="button" variant="ghost" size="sm" class="min-h-11" onclick={onCancel}>
			{t.entry.links.cancel}
		</Button>
		<Button type="submit" size="sm" class="min-h-11" busy={saving} disabled={!chosen || !word}>
			{replace ? t.entry.links.correct : t.entry.links.submit}
		</Button>
	</div>
</form>
