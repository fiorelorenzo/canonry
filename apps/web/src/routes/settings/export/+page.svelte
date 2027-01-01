<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).settings);
</script>

<p class="mt-4 text-body text-ink-2">
	{t.export.para1Before}<code class="text-ink">[[Name]]</code>{t.export.para1After}
</p>
<p class="mt-2 text-body text-ink-2">
	{t.export.para2Before}<code class="text-ink">visibility</code>{t.export.para2After}
</p>

{#if data.universes.length === 0}
	<div class="mt-8">
		<EmptyState kind="cold" message={t.export.emptyState} />
	</div>
{:else}
	<ul class="mt-8 flex flex-col gap-3">
		{#each data.universes as universe (universe.id)}
			<li class="flex items-center justify-between gap-3 rounded-surface bg-panel p-5">
				<span class="min-w-0 font-serif text-title font-semibold break-words text-ink">
					{universe.name}
				</span>

				<Button href={resolve(`settings/export/${universe.slug}`)} variant="secondary">
					{t.export.downloadButton}
				</Button>
			</li>
		{/each}
	</ul>
{/if}
