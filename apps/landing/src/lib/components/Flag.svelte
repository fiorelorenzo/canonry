<script lang="ts">
	/** RD13: a language is named by its own name with its flag beside it. The flag is
	 * decoration: the name carries the meaning. */
	import type { Locale } from '#lib/i18n.ts';

	let { locale }: { locale: Locale } = $props();
</script>

<svg
	viewBox="0 0 30 20"
	width="18"
	height="12"
	class="shrink-0 rounded-[2px] outline-1 outline-line-2"
	aria-hidden="true"
>
	{#if locale === 'it'}
		<path fill="#009246" d="M0 0h10v20H0z" />
		<path fill="#fff" d="M10 0h10v20H10z" />
		<path fill="#ce2b37" d="M20 0h10v20H20z" />
	{:else}
		<path fill="#012169" d="M0 0h30v20H0z" />
		<path stroke="#fff" stroke-width="4" d="m0 0 30 20M30 0 0 20" />
		<path stroke="#c8102e" stroke-width="1.6" d="m0 0 30 20M30 0 0 20" />
		<path stroke="#fff" stroke-width="6.6" d="M15 0v20M0 10h30" />
		<path stroke="#c8102e" stroke-width="4" d="M15 0v20M0 10h30" />
	{/if}
</svg>
