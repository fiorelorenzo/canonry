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

<main id="main" class="shell pt-4 lg:pt-10">
	<div
		class="mx-auto grid max-w-2xl justify-items-center gap-5 rounded-surface bg-panel px-6 py-12 text-center sm:px-12 sm:py-16"
	>
		<span class="grid size-20 place-items-center rounded-full {TONE[tone]}">
			<Icon name={icon} size={34} />
		</span>
		<h1 class="font-display text-display text-balance">{title}</h1>
		<p class="lead">{text}</p>
		<div class="flex flex-wrap justify-center gap-2.5">{@render children()}</div>
	</div>
</main>
