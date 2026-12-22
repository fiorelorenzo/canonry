<script lang="ts">
	/**
	 * The end of a link: a confirmation or newsletter click, a page that is not there. Reached
	 * from an email or by mistake, so it is `noindex`.
	 */
	import type { Snippet } from 'svelte';
	import Icon, { type IconName } from './Icon.svelte';

	let {
		tone,
		icon,
		title,
		text,
		children
	}: {
		tone: 'ok' | 'warn' | 'danger';
		icon: IconName;
		title: string;
		text: string;
		children: Snippet;
	} = $props();

	const TONE = {
		ok: 'bg-ok-bg text-ok',
		warn: 'bg-warn-bg text-warn',
		danger: 'bg-danger-bg text-danger'
	};
</script>

<svelte:head>
	<title>{title}: Canonry</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main
	id="main"
	class="mx-auto grid min-h-96 max-w-[32.5rem] content-start justify-items-center gap-4 px-5 pt-11 text-center md:pt-18"
>
	<span
		class="grid size-16 place-items-center rounded-full border-[1.5px] border-current {TONE[tone]}"
	>
		<Icon name={icon} size={28} />
	</span>
	<h1 class="font-display text-page-title text-balance">{title}</h1>
	<p class="max-w-[44ch] text-ink-2">{text}</p>
	<div class="flex flex-wrap justify-center gap-2.5">{@render children()}</div>
</main>
