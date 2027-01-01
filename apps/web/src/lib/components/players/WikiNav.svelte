<script lang="ts">
	/** The parts of a wiki (LOR-2273): at the thumb on a phone, a quiet list beside the text on a
	 * wide screen. */
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import SearchIcon from '@lucide/svelte/icons/search';
	import ShapesIcon from '@lucide/svelte/icons/shapes';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { Section } from '#lib/players/sections.ts';

	let {
		universeSlug,
		locale,
		current
	}: { universeSlug: string; locale: Locale; current: 'diary' | 'search' | Section } = $props();

	let t = $derived(messages(locale).players.nav);
	let parts = $derived([
		{ key: 'diary', path: '', icon: BookOpenIcon },
		{ key: 'people', path: '/browse/people', icon: UsersIcon },
		{ key: 'places', path: '/browse/places', icon: MapPinIcon },
		{ key: 'other', path: '/browse/other', icon: ShapesIcon },
		{ key: 'search', path: '/browse/search', icon: SearchIcon }
	] as const);
</script>

<nav
	aria-label={t.label}
	class="fixed inset-x-2 bottom-2 z-30 rounded-surface bg-panel-2 p-1.5 float-edge xl:inset-x-auto xl:top-20 xl:bottom-auto xl:left-6 xl:w-44 xl:bg-transparent xl:p-0 xl:shadow-none print:hidden"
>
	<ul class="grid grid-cols-5 gap-1 xl:grid-cols-1">
		{#each parts as part (part.key)}
			{@const href = resolve(`p/${universeSlug}${part.path}`)}
			<li>
				<!-- An entry stands inside a list without being its page. -->
				<a
					{href}
					aria-current={page.url.pathname === href
						? 'page'
						: part.key === current
							? 'true'
							: undefined}
					class="grid min-h-14 place-content-center justify-items-center gap-1 rounded-2xl text-meta font-semibold text-ink transition-colors hover:bg-panel aria-[current]:bg-selected xl:flex xl:min-h-11 xl:items-center xl:justify-start xl:gap-3 xl:px-3"
				>
					<part.icon aria-hidden="true" class="size-5" />
					{t[part.key]}
				</a>
			</li>
		{/each}
	</ul>
</nav>
