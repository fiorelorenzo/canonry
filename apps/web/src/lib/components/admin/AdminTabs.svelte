<script lang="ts">
	/** The staff pages as one set: the four of them in every one of their headers. */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.js';

	let { locale }: { locale: Locale } = $props();
	const t = $derived(messages(locale).admin.tabs);
	const tabs = $derived(
		(['indexing', 'metrics', 'models', 'pricing'] as const).map((id) => ({
			id,
			label: t[id],
			href: resolve(`admin/${id}`)
		}))
	);
</script>

<nav aria-label={t.label}>
	<ul class="flex flex-wrap gap-x-5">
		{#each tabs as tab (tab.id)}
			{@const current = page.url.pathname === tab.href}
			<li>
				<a
					href={tab.href}
					aria-current={current ? 'page' : undefined}
					class={cn(
						'inline-block border-b-2 py-1.5 text-body font-medium',
						current ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:bg-panel-2'
					)}
				>
					{tab.label}
				</a>
			</li>
		{/each}
	</ul>
</nav>
