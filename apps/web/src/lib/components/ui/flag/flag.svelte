<script lang="ts">
	/**
	 * A drawn flag for a language (RD13), shown beside the language's own name and never in
	 * place of it, so it is hidden from a screen reader. The colours are the flags' own, the
	 * same in both palettes, which is why they are literals here.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Locale } from '#lib/i18n/index.ts';

	let { locale, class: className }: { locale: Locale; class?: string } = $props();
</script>

<svg
	class={cn('h-3 w-4.5 flex-none rounded-[2px] ring-1 ring-line-2', className)}
	viewBox={locale === 'it' ? '0 0 3 2' : '0 0 60 40'}
	preserveAspectRatio="none"
	aria-hidden="true"
>
	{#if locale === 'it'}
		<rect width="1" height="2" fill="#009246" />
		<rect x="1" width="1" height="2" fill="#fff" />
		<rect x="2" width="1" height="2" fill="#ce2b37" />
	{:else}
		<rect width="60" height="40" fill="#012169" />
		<path d="M0 0 60 40M60 0 0 40" stroke="#fff" stroke-width="8" />
		<path d="M0 0 60 40M60 0 0 40" stroke="#c8102e" stroke-width="3" />
		<path d="M30 0V40M0 20H60" stroke="#fff" stroke-width="13" />
		<path d="M30 0V40M0 20H60" stroke="#c8102e" stroke-width="7" />
	{/if}
</svg>
