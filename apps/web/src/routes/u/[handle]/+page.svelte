<script lang="ts">
	/**
	 * Issue #158: the profile. Three things, which is the whole decision recorded on that
	 * issue - the display name, the handle, and the worlds their owner has published. No
	 * avatar, because this product has none anywhere and inventing one here would be a new
	 * surface inside a new surface.
	 *
	 * Guardrail 6 was decided before this template ran: `publicProfileByHandle` lists a world
	 * because a stranger can read something on it, never because somebody owns it, and every
	 * world link goes to `/p/<slug>`, the players' wiki, never to `/w/<slug>`, which is the
	 * GM's own side of the same world. There is no filtering left to do here and none is done
	 * here, which is what `../leak.test.ts` checks against the payload rather than the pixels.
	 *
	 * The empty state is the one that matters, because at launch most profiles will be it: a
	 * heading over nothing is what got this issue deferred in August. It uses `derived` rather
	 * than `cold` deliberately - the reason it is empty is structural (a world becomes public
	 * only when its entries are revealed at the table, SPEC.md §10 and decision E5) rather
	 * than a matter of somebody not getting round to it, and `derived` is the variant that
	 * carries that second sentence.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).profile);

	function formatWhen(value: Date | string): string {
		const date = typeof value === 'string' ? new Date(value) : value;
		return dateFormat(data.locale, { dateStyle: 'long' }).format(date);
	}
</script>

<svelte:head><title>{tabTitle(data.profile.name)}</title></svelte:head>

<Page width="reading" quiet bare title={data.profile.name}>
	<header class="pt-6 pb-8 md:pt-12 md:pb-10">
		<h1 class="font-display text-display text-balance break-words text-ink">{data.profile.name}</h1>
		<p class="mt-2 text-body break-all text-muted">/u/{data.profile.handle}</p>
	</header>

	{#if data.profile.worlds.length === 0}
		<EmptyState kind="derived" message={t.emptyMessage} explanation={t.emptyExplanation} />
	{:else}
		<h2 class="mb-3 font-display text-head text-ink">{t.worldsHeading}</h2>
		<ul class="grid gap-3">
			{#each data.profile.worlds as world (world.slug)}
				<li>
					<a
						href={resolve(`p/${world.slug}`)}
						class="group flex items-center gap-4 rounded-surface bg-panel p-5 transition-colors hover:bg-panel-2"
					>
						<KindSymbol kind="place" size="lg" />
						<span class="min-w-0 flex-1">
							<span
								class="block font-display text-head text-ink group-hover:underline group-hover:underline-offset-4"
							>
								{world.name}
							</span>
							<span class="block text-meta text-muted">
								{t.worldMeta(world.readableEntries, formatWhen(world.lastPublishedAt))}
							</span>
						</span>
						<ChevronRightIcon class="size-4.5 shrink-0 text-ink-2" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</Page>
