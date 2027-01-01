<!-- Somebody in the room: a picture, a line, what the players have of them, and what to do. -->
<script lang="ts">
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import LockIcon from '@lucide/svelte/icons/lock';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import PenIcon from '@lucide/svelte/icons/pen-line';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { IndexedEntry } from '#lib/desk/world.ts';
	import Avatar from './Avatar.svelte';
	import { lineOf } from './words.ts';

	let {
		slug,
		entry,
		safe,
		roomy,
		locale,
		note,
		onopen,
		onreveal,
		onhide,
		onnote,
		onleave
	}: {
		slug: string;
		entry: IndexedEntry;
		safe: boolean;
		/** Few in the room: a large card each. */
		roomy: boolean;
		locale: Locale;
		/** The last thing noted about them tonight, never on a covered screen. */
		note?: string;
		onopen: () => void;
		onreveal: () => void;
		onhide: () => void;
		onnote: () => void;
		onleave: () => void;
	} = $props();

	const t = $derived(messages(locale).desk.room);
	const covered = $derived(safe && entry.players === 'none');
	const name = $derived(safe ? (entry.playersName ?? '') : entry.name);
	const line = $derived(lineOf(entry, safe));
	const state = $derived(
		entry.onlyYou
			? t.onlyYou
			: entry.players === 'none'
				? t.hidden
				: entry.players === 'part'
					? t.part
					: t.known
	);
</script>

<article
	class={[
		'relative flex animate-in gap-4 rounded-surface bg-panel p-3 duration-change ease-arrive fade-in-0 slide-in-from-bottom-2',
		roomy && 'md:p-3.5 xl:gap-5'
	]}
	data-person={entry.slug}
>
	<div class="relative shrink-0 self-start">
		<Avatar
			{slug}
			{entry}
			{safe}
			symbol="lg"
			class={roomy
				? 'h-28 w-23 rounded-lg md:h-36 md:w-28 min-[67.5rem]:h-44 min-[67.5rem]:w-34 min-[86rem]:h-53 min-[86rem]:w-42'
				: 'h-24 w-20 rounded-lg md:h-28 md:w-22'}
		/>
		<span
			class={[
				'absolute bottom-2 left-2 grid size-8 place-items-center rounded-md',
				entry.players === 'none' ? 'bg-paper text-ink' : 'bg-ok-bg text-ok'
			]}
			title={state}
		>
			{#if entry.onlyYou}
				<LockIcon class="size-4" aria-hidden="true" />
			{:else if entry.players === 'none'}
				<EyeOffIcon class="size-4" aria-hidden="true" />
			{:else}
				<EyeIcon class="size-4" aria-hidden="true" />
			{/if}
			<span class="sr-only">{state}</span>
		</span>
	</div>
	<div class="flex min-w-0 flex-1 flex-col gap-1">
		<h3 class={['font-display text-ink', roomy ? 'text-head' : 'text-title']}>
			{#if covered}
				<span class="mt-1 inline-block h-5 w-32 rounded-sm bg-panel-2" aria-label={t.hidden}></span>
			{:else}
				<!-- The whole card opens the entry; its own buttons stand above that. -->
				<button
					type="button"
					class="text-left break-words after:absolute after:inset-0 after:rounded-surface"
					onclick={onopen}
				>
					{name}
				</button>
			{/if}
		</h3>
		{#if covered}
			<span class="h-4 w-full rounded-sm bg-panel-2" aria-hidden="true"></span>
			<span class="h-4 w-2/3 rounded-sm bg-panel-2" aria-hidden="true"></span>
		{:else if line}
			<p class={['text-prose break-words text-ink-2', roomy ? 'line-clamp-4' : 'line-clamp-2']}>
				{line}
			</p>
		{/if}
		{#if note}
			{#key note}
				<p
					class="flex animate-in items-start gap-2 rounded-md bg-panel-2 px-3 py-1.5 text-body text-ink duration-change fade-in-0 slide-in-from-bottom-2"
					data-card-note
				>
					<PenIcon aria-hidden="true" class="mt-1 size-3.5 shrink-0 text-muted" />
					<span class="line-clamp-2 min-w-0 break-words">{note}</span>
				</p>
			{/key}
		{/if}
		<div class="relative z-10 mt-auto flex flex-wrap justify-end gap-1.5 pt-1">
			{#if !safe && !entry.onlyYou}
				{#if entry.players !== 'whole'}
					<Button type="button" variant="secondary" class="min-h-11 px-3.5" onclick={onreveal}>
						{t.reveal}
					</Button>
				{:else}
					<Button type="button" variant="secondary" class="min-h-11 px-3.5" onclick={onhide}>
						{t.hide}
					</Button>
				{/if}
			{/if}
			{#if !covered}
				<Button
					type="button"
					variant="secondary"
					size="icon"
					aria-label={t.note(name)}
					title={t.note(name)}
					onclick={onnote}
				>
					<PenIcon aria-hidden="true" class="size-4.5" />
				</Button>
			{/if}
			<Button
				type="button"
				variant="ghost"
				size="icon"
				aria-label={t.leave(covered ? t.hidden : name)}
				title={t.leave(covered ? t.hidden : name)}
				onclick={onleave}
			>
				<LogOutIcon aria-hidden="true" class="size-4.5" />
			</Button>
		</div>
	</div>
</article>
