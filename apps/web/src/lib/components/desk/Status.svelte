<!-- What the players have of an entry, said with a shape and words. -->
<script lang="ts">
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { IndexedEntry } from '#lib/desk/world.ts';

	let { entry, locale }: { entry: IndexedEntry; locale: Locale } = $props();
	const t = $derived(messages(locale).desk.room);
</script>

<span class="inline-flex items-center gap-1.5 text-meta text-muted">
	{#if entry.onlyYou}
		<LockIcon class="size-3.5" aria-hidden="true" />{t.onlyYou}
	{:else if entry.players === 'none'}
		<EyeOffIcon class="size-3.5" aria-hidden="true" />{t.hidden}
	{:else}
		<EyeIcon class="size-3.5 text-ok" aria-hidden="true" />{entry.players === 'part'
			? t.part
			: t.known}
	{/if}
</span>
