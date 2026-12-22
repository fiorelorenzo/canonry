<script lang="ts">
	/**
	 * A picture of the table screen with its search working: names and aliases of the people
	 * at the declared place. The actions are drawn, not offered: nothing here would do them.
	 */
	import type { HomeCopy } from '#lib/copy/home.ts';
	import Icon from './Icon.svelte';

	let { t }: { t: HomeCopy['table'] } = $props();

	let query = $state('');
	let people = $derived.by(() => {
		const wanted = query.trim().toLowerCase();
		return t.people.filter((person) =>
			[person.name, person.alias].some((name) => name.toLowerCase().includes(wanted))
		);
	});
</script>

<div class="grid gap-4 rounded-lg border border-line bg-panel p-5">
	<div class="flex items-center gap-3">
		<span
			class="grid size-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-selected-strong"
		>
			<Icon name="map-pin" size={18} />
		</span>
		<div>
			<p class="font-serif text-title font-semibold">{t.place}</p>
			<p class="text-meta text-ink-2">{t.session}</p>
		</div>
	</div>
	<label class="grid gap-1.5">
		<span class="text-body font-semibold">{t.whoLabel}</span>
		<input
			type="text"
			bind:value={query}
			autocomplete="off"
			placeholder={t.whoPlaceholder}
			class="min-h-11 rounded-md border-[1.5px] border-line-2 bg-panel px-3 text-body transition-colors placeholder:text-muted hover:border-ink-2 focus-visible:border-focus focus-visible:outline-offset-0"
		/>
	</label>
	<!-- The count is what is announced: the list itself would be read out on every keystroke. -->
	<p class="sr-only" aria-live="polite">
		{query.trim() === '' ? '' : people.length ? t.found(people.length) : t.nobody}
	</p>
	<ul class="min-h-32">
		{#each people as person (person.name)}
			<li class="flex items-center gap-3 border-b border-line py-2.5">
				<span
					class="grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] border-ink"
				>
					<Icon name="user" size={13} />
				</span>
				<span class="min-w-0">
					<b class="block">{person.name}</b>
					<span class="block text-meta text-ink-2">{person.what} · {t.aka(person.alias)}</span>
				</span>
			</li>
		{:else}
			<li class="py-2.5 text-muted">{t.nobody}</li>
		{/each}
	</ul>
	<ul class="flex flex-wrap gap-2">
		{#each t.actions as action (action)}
			<li class="rounded-md border-[1.5px] border-line-2 px-3 py-1 text-body font-semibold">
				{action}
			</li>
		{/each}
	</ul>
</div>
