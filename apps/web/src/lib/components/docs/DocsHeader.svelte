<script lang="ts">
	/**
	 * The bar over the guides and the privacy page for somebody who is not signed in: who this
	 * is, the two places it leads and the way in. A signed-in reader has the app's own shell.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.js';

	let { locale }: { locale: Locale } = $props();
	const t = $derived(messages(locale).docs.header);
	const links = $derived([
		// `in` is the part of the bar a reader is under; `aria-current` is the page itself.
		{ href: resolve('docs'), label: t.guides, in: page.route.id?.startsWith('/docs') },
		{ href: resolve('privacy'), label: t.privacy, in: page.route.id === '/privacy' }
	]);
</script>

<header class="border-b border-line print:hidden">
	<div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3 md:px-8">
		<a
			href={resolve('/')}
			class="flex items-center gap-2 font-serif text-title font-semibold text-ink"
		>
			<Mark size={22} />Canonry
		</a>
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
			<nav aria-label={t.label} class="flex gap-4">
				{#each links as link (link.href)}
					<a
						href={link.href}
						aria-current={page.url.pathname === link.href ? 'page' : undefined}
						class={cn(
							'border-b-2 py-1 text-body font-medium',
							link.in ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:bg-panel-2'
						)}
					>
						{link.label}
					</a>
				{/each}
			</nav>
			<Button href={resolve('auth/sign-in')} variant="secondary" size="sm">{t.signIn}</Button>
		</div>
	</div>
</header>
