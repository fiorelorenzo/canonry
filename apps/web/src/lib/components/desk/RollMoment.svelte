<!--
	LOR-2288: a roll has its moment: the total large for a couple of seconds with the dice that
	made it, over the room and in nobody's way. Then it rests in the line under the room, with
	its undo, and in the list of the session, which say the same. Nothing travels under reduced
	motion.
-->
<script lang="ts">
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { Deed } from '#lib/desk/evening.ts';
	import { readRoll } from './words.ts';

	let {
		roll,
		locale,
		onend
	}: {
		roll: Extract<Deed, { kind: 'roll' }>;
		locale: Locale;
		onend: () => void;
	} = $props();

	const SHOWN_MS = 2200;

	const t = $derived(messages(locale).desk);
	const read = $derived(readRoll(roll));
	/** A table's title, and the row drawn from it. */
	const drawn = $derived.by(() => {
		const at = roll.label.indexOf(': ');
		return at === -1
			? { title: roll.label, text: '' }
			: { title: roll.label.slice(0, at), text: roll.label.slice(at + 2) };
	});
	const tone = $derived(
		read.natural === 20 ? 'text-ok' : read.natural === 1 ? 'text-danger' : 'text-ink'
	);

	$effect(() => {
		const timer = setTimeout(onend, SHOWN_MS);
		return () => clearTimeout(timer);
	});
</script>

<div
	class="pointer-events-none absolute inset-0 z-20 grid place-items-center p-4"
	aria-hidden="true"
>
	<div
		class="flex max-w-full min-w-56 animate-in flex-col items-center gap-2 rounded-surface bg-panel-2 px-10 py-7 text-center float-edge duration-panel ease-arrive fade-in-0 zoom-in-90"
		data-roll-moment={read.natural ?? ''}
	>
		{#if roll.table}
			<p class="text-body font-semibold text-muted">{drawn.title}</p>
			{#if drawn.text}
				<p class="max-w-measure font-display text-head break-words text-ink">{drawn.text}</p>
			{/if}
			<p class="font-display text-page-title text-ink tabular-nums">{roll.total}</p>
		{:else}
			<p class="text-body font-semibold text-muted">
				{[roll.label, roll.advantage ? t.field[roll.advantage] : ''].filter(Boolean).join(' ')}
			</p>
			<p class={['font-display text-figure tabular-nums', tone]}>{roll.total}</p>
			{#if read.natural}
				<p class={['font-display text-head', tone]}>{t.dice.natural(read.natural)}</p>
			{/if}
			<!-- One die with nothing added says nothing the total has not. -->
			{#if read.kept.length > 1 || read.dropped.length || read.plus}
				<ul class="flex max-w-80 flex-wrap items-center justify-center gap-1.5">
					{#each read.kept as die, i (i)}
						<li
							class="grid size-10 place-items-center rounded-md bg-control text-title font-semibold text-ink tabular-nums"
						>
							{die}
						</li>
					{/each}
					{#if read.plus}
						<li class="px-1 text-title font-semibold text-ink tabular-nums">
							{read.plus > 0 ? `+${read.plus}` : `−${-read.plus}`}
						</li>
					{/if}
					{#each read.dropped as die, i (i)}
						<li
							class="grid size-10 place-items-center rounded-md text-title text-muted tabular-nums line-through ring-2 ring-control ring-inset"
						>
							{die}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>
</div>
