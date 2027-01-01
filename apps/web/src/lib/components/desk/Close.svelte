<!--
	LOR-2283: closing an evening in three minutes, from what was done in it: where it stopped,
	what the players now know, notes to keep, people made up tonight, the next date. It needs no
	transcript, and every line typed is kept on this device until the server has it.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import CheckIcon from '@lucide/svelte/icons/check';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PenIcon from '@lucide/svelte/icons/pen-line';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { Evening } from '#lib/desk/evening.ts';
	import type { WorldIndex } from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import DayPicker from './DayPicker.svelte';
	import type { DeskState } from './desk.svelte.ts';

	let {
		desk,
		index,
		evening,
		safe,
		userId,
		locale,
		recapId,
		recording,
		onfinish
	}: {
		desk: DeskState;
		index: WorldIndex;
		evening: Evening;
		/** The players can see the screen: none of the GM's words are drawn. */
		safe: boolean;
		userId: string;
		locale: Locale;
		/** The recording of tonight, once it ended. */
		recapId: string | null;
		recording: boolean;
		onfinish: () => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.close);

	const draftKey = untrack(() => `canonry:desk-stopped:${userId}:${desk.slug}:${desk.eveningId}`);
	function kept(): string | null {
		try {
			return localStorage.getItem(draftKey);
		} catch {
			return null;
		}
	}
	// From the evening itself, never its covered projection, which has no words.
	let stopped = $state(untrack(() => kept() ?? desk.evening.stopped));
	let nextDate = $state(untrack(() => desk.evening.nextDate));

	$effect(() => {
		const value = stopped;
		try {
			localStorage.setItem(draftKey, value);
		} catch {
			// Storage off: the field is all there is.
		}
	});

	/** Files what was typed, when it changed. */
	function file() {
		if (stopped.trim() !== desk.evening.stopped) {
			desk.do({ kind: 'stopped', text: stopped.trim() });
		}
		if (nextDate !== desk.evening.nextDate) desk.do({ kind: 'nextDate', date: nextDate });
	}

	function finish() {
		file();
		desk.do({ kind: 'end' });
		try {
			localStorage.removeItem(draftKey);
		} catch {
			// Same as above.
		}
		onfinish();
	}

	const name = (id: string | null) => (id ? (index.byId.get(id)?.name ?? '') : '');
	const time = (at: string) =>
		new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
	/** Undone reveals leave the list; one whose undo the server refused can still be hidden. */
	const tried = new SvelteSet<string>();

	function undoReveal(id: string) {
		tried.add(id);
		desk.do({ kind: 'undo', of: id });
	}
</script>

<svelte:window onbeforeunload={file} />

{#snippet actions()}
	<Button
		type="button"
		variant="ghost"
		class="min-h-13 max-md:flex-1"
		onclick={() => {
			file();
			desk.do({ kind: 'reopen' });
		}}
	>
		{t.back}
	</Button>
	<Button type="button" class="min-h-13 px-8 text-title max-md:flex-1" onclick={finish}>
		{t.done}
	</Button>
{/snippet}

<div class="mx-auto flex h-full min-h-0 w-full max-w-[90rem] flex-col gap-3" data-close>
	<header class="flex flex-wrap items-center gap-3">
		<h1 class="font-display text-page-title text-ink">{t.title}</h1>
		<div class="ml-auto flex items-center gap-2 max-md:hidden">{@render actions()}</div>
	</header>
	<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
		<div class="grid content-start gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
			<div class="flex min-w-0 flex-col gap-3">
				{#if safe}
					<p class="rounded-surface bg-panel p-5 text-prose text-muted">{t.covered}</p>
				{/if}
				<section class={['rounded-surface bg-panel p-4', safe && 'hidden']}>
					<label class="block">
						<span class="mb-2 block px-1 text-meta font-semibold text-muted">{t.stoppedLabel}</span>
						<textarea
							class="block min-h-36 w-full resize-y rounded-lg border-[1.5px] border-edge bg-field px-4 py-3 font-serif text-head font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
							placeholder={t.stopped}
							maxlength="2000"
							bind:value={stopped}
							onblur={file}></textarea>
					</label>
				</section>

				{#if evening.made.length}
					<section class="rounded-surface bg-panel p-5" aria-labelledby="close-born">
						<h2 id="close-born" class="mb-1 font-display text-head text-ink">{t.born}</h2>
						<ul class="flex flex-col">
							{#each evening.made as one (one.id)}
								<li class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-1">
									<span class="min-w-0 flex-1">
										<span class="block font-display text-title break-words text-ink">
											{one.name}
										</span>
										{#if one.role}<span class="block text-meta text-muted">{one.role}</span>{/if}
									</span>
									{#if one.choice}
										<span class="text-body font-semibold text-muted">
											{one.choice === 'keep'
												? t.kept
												: one.choice === 'same'
													? t.sameDone
													: t.noDone}
										</span>
									{:else}
										<span
											class="grid grid-cols-[1fr_auto_1fr] gap-2 max-sm:w-full sm:flex sm:flex-wrap"
										>
											<Button
												type="button"
												class="min-h-11"
												onclick={() => desk.do({ kind: 'keepMade', of: one.id, choice: 'keep' })}
											>
												{t.keep}
											</Button>
											<Button
												type="button"
												variant="secondary"
												class="min-h-11"
												onclick={() => desk.do({ kind: 'keepMade', of: one.id, choice: 'same' })}
											>
												{t.same}
											</Button>
											<Button
												type="button"
												variant="ghost"
												class="min-h-11"
												onclick={() => desk.do({ kind: 'keepMade', of: one.id, choice: 'no' })}
											>
												{t.no}
											</Button>
										</span>
									{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				<section class="rounded-surface bg-panel p-5">
					<div class="flex flex-wrap items-center gap-3">
						<span class="font-display text-title text-ink">{t.nextDate}</span>
						<DayPicker bind:value={nextDate} {locale} label={t.nextDate} onchange={file} />
					</div>
				</section>
			</div>

			<div class="flex min-w-0 flex-col gap-3">
				<section class="rounded-surface bg-panel p-5" aria-labelledby="close-knows">
					<h2 id="close-knows" class="mb-1 font-display text-head text-ink">{t.knows}</h2>
					<ul class="flex flex-col">
						{#each evening.reveals as one (one.id)}
							<li class="flex min-h-14 items-center gap-3 py-1">
								<span class="min-w-0 flex-1">
									<span class="block text-prose break-words text-ink">
										{one.sentence ?? one.name}
									</span>
									<span class="text-meta text-muted">
										{[one.sentence ? one.name : '', time(one.at)].filter(Boolean).join(' · ')}
									</span>
								</span>
								{#if desk.pending.has(one.entityId)}
									<span class="text-meta font-semibold text-muted" role="status">{t.waiting}</span>
								{:else if tried.has(one.id)}
									<Button
										type="button"
										variant="secondary"
										class="min-h-11"
										onclick={() => desk.do({ kind: 'hide', entityId: one.entityId })}
									>
										{t.hide}
									</Button>
								{:else}
									<Button
										type="button"
										variant="secondary"
										class="min-h-11"
										onclick={() => undoReveal(one.id)}
									>
										{t.undo}
									</Button>
								{/if}
							</li>
						{:else}
							<li class="text-prose text-muted">{t.nothing}</li>
						{/each}
					</ul>
				</section>

				<section
					class={['rounded-surface bg-panel p-5', safe && 'hidden']}
					aria-labelledby="close-notes"
				>
					<h2 id="close-notes" class="mb-1 font-display text-head text-ink">{t.notes}</h2>
					<ul class="flex flex-col">
						{#each evening.notes as one (one.id)}
							<li>
								<button
									type="button"
									class="flex min-h-14 w-full items-center gap-3 rounded-md py-1.5 text-left"
									aria-pressed={one.keep}
									onclick={() => desk.do({ kind: 'keepNote', of: one.id, keep: !one.keep })}
								>
									<span
										class={[
											'grid size-7 shrink-0 place-items-center rounded-sm border-[1.5px] transition-colors duration-change',
											one.keep ? 'border-primary bg-primary text-primary-foreground' : 'border-edge'
										]}
									>
										{#if one.keep}<CheckIcon class="size-4" aria-hidden="true" />{/if}
									</span>
									<span class="min-w-0 flex-1">
										<span
											class={[
												'block text-prose break-words',
												one.keep ? 'text-ink' : 'text-muted line-through'
											]}
										>
											{one.text}
										</span>
										<span class="text-meta text-muted">
											{[one.aboutId ? name(one.aboutId) : t.aboutEvening, time(one.at)].join(' · ')}
										</span>
									</span>
								</button>
							</li>
						{/each}
						{#each evening.marks as one (one.id)}
							<li class="flex min-h-11 items-center gap-3 py-1">
								<span class="grid size-7 shrink-0 place-items-center">
									<PenIcon class="size-4 text-muted" aria-hidden="true" />
								</span>
								<span class="min-w-0 flex-1 text-prose break-words text-ink-2">
									{one.label ? m.desk.log.mark(one.label) : m.desk.log.marked}
								</span>
								<span class="text-meta text-muted">{time(one.at)}</span>
							</li>
						{/each}
						{#if !evening.notes.length && !evening.marks.length}
							<li class="text-prose text-muted">{t.noNotes}</li>
						{/if}
					</ul>
				</section>

				{#if recapId || recording}
					<section class="flex items-center gap-4 rounded-surface bg-panel p-5">
						<MicIcon class="size-6 shrink-0 text-muted" aria-hidden="true" />
						{#if recapId}
							<a
								class="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
								href={resolve(`w/${desk.slug}/recap/${recapId}`)}
							>
								{t.recap}
							</a>
						{:else}
							<p class="text-body text-ink-2">{t.recapWaiting}</p>
						{/if}
					</section>
				{:else if evening.notes.length}
					<p class="px-5 text-meta text-muted">{t.noRecording}</p>
				{/if}
			</div>
		</div>
	</div>
	<!-- The close's two presses, under the thumb on a phone. -->
	<div class="flex gap-2 md:hidden" data-close-actions>{@render actions()}</div>
</div>
