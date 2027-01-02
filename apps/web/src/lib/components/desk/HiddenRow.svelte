<!--
	One sentence the players do not have yet, as the desk's three lists draw it. A secret says so
	with a closed eye and the word (LOR-2291): it must not read like the rest before it is pressed.
-->
<script lang="ts">
	import EyeClosedIcon from '@lucide/svelte/icons/eye-closed';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { IndexedEntry } from '#lib/desk/world.ts';

	let {
		entry,
		sentence,
		secret,
		locale,
		onpress
	}: {
		entry: IndexedEntry;
		sentence: string;
		secret: boolean;
		locale: Locale;
		onpress: () => void;
	} = $props();
</script>

<li>
	<button
		type="button"
		class="w-full rounded-md px-3 py-2 text-left hover:bg-control"
		onclick={onpress}
	>
		<span class="block font-serif text-prose text-ink">{sentence}</span>
		<span class="flex flex-wrap items-center gap-x-2 text-meta text-muted">
			{entry.name}
			{#if secret}
				<span class="inline-flex items-center gap-1 font-semibold text-ink" data-secret-row>
					<EyeClosedIcon class="size-3.5" aria-hidden="true" />
					{messages(locale).desk.prepare.secret}
				</span>
			{/if}
		</span>
	</button>
</li>
