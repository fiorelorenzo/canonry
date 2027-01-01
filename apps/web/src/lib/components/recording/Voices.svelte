<!--
	LOR-2284: whose the voices are, asked before the recap is read, with what each one said. Nothing
	of a voice is kept: only the name the GM gives it.
-->
<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { PageData } from '../../../routes/w/[universe]/recap/[id]/$types';
	import { clock } from './recording.svelte.ts';

	let {
		voices,
		people,
		asks,
		locale,
		naming,
		busy,
		onName,
		onSettle
	}: {
		voices: PageData['voices'];
		/** Names of those who agreed, offered while typing. */
		people: string[];
		/** Requests to remove somebody's words whose voice is not known. */
		asks: { consentId: string; name: string }[];
		locale: Locale;
		/** True where the names are still asked for. */
		naming: boolean;
		busy: boolean;
		onName: (voices: Record<string, string>) => void;
		onSettle: (consentId: string, voices: string[]) => void;
	} = $props();

	const t = $derived(messages(locale).recording.recap);

	let names = $state<Record<string, string>>({});
	let picked = $state<Record<string, string[]>>({});

	const label = (key: string, name: string) => name || (/^\d+$/.test(key) ? t.voice(key) : key);
</script>

{#snippet said(voice: PageData['voices'][number])}
	<ul class="grid gap-1">
		{#each voice.lines as line (line.atMs)}
			<li class="font-serif text-body text-ink">
				<span class="mr-2 text-meta font-semibold text-ink-2 tabular-nums">{clock(line.atMs)}</span>
				{line.text}
			</li>
		{/each}
	</ul>
{/snippet}

{#each asks as ask (ask.consentId)}
	<section class="grid gap-3 rounded-surface bg-warn-bg p-5">
		<h2 class="font-display text-head text-ink">{t.whoOf(ask.name)}</h2>
		{#each voices as voice (voice.key)}
			<label class="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-surface bg-panel p-4">
				<input
					type="checkbox"
					class="mt-1 size-5 accent-ink"
					checked={picked[ask.consentId]?.includes(voice.key) ?? false}
					onchange={(event) => {
						const others = (picked[ask.consentId] ?? []).filter((key) => key !== voice.key);
						picked[ask.consentId] = event.currentTarget.checked ? [...others, voice.key] : others;
					}}
				/>
				<span class="grid gap-2">
					<span class="font-semibold text-ink">{label(voice.key, voice.name)}</span>
					{@render said(voice)}
				</span>
			</label>
		{/each}
		<div class="flex flex-wrap gap-2">
			<Button
				disabled={busy || !(picked[ask.consentId]?.length ?? 0)}
				onclick={() => onSettle(ask.consentId, picked[ask.consentId]!)}
			>
				{t.confirm}
			</Button>
			<Button variant="secondary" disabled={busy} onclick={() => onSettle(ask.consentId, [])}>
				{t.noWords}
			</Button>
		</div>
	</section>
{/each}

{#if naming}
	<form
		class="grid gap-3"
		onsubmit={(event) => {
			event.preventDefault();
			onName(names);
		}}
	>
		<h2 class="font-display text-head text-ink">{t.names}</h2>
		<datalist id="people-at-table">
			{#each people as person (person)}<option value={person}></option>{/each}
		</datalist>
		{#each voices as voice (voice.key)}
			<div class="grid gap-3 rounded-surface bg-panel p-4 md:grid-cols-[minmax(0,1fr)_16rem]">
				<div class="grid content-start gap-2">
					<p class="font-semibold text-ink">{label(voice.key, '')}</p>
					{@render said(voice)}
				</div>
				<label class="grid content-start gap-1">
					<span class="text-meta font-semibold text-ink-2">{t.who}</span>
					<Input
						list="people-at-table"
						maxlength={80}
						autocomplete="off"
						bind:value={() => names[voice.key] ?? voice.name, (value) => (names[voice.key] = value)}
					/>
				</label>
			</div>
		{/each}
		<div class="flex flex-wrap gap-2">
			<Button type="submit" {busy}>{t.namesDone}</Button>
			<Button type="button" variant="ghost" disabled={busy} onclick={() => onName({})}>
				{t.namesSkip}
			</Button>
		</div>
	</form>
{/if}
