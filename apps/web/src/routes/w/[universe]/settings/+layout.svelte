<script lang="ts">
	/**
	 * The world's settings (RD13): one page, `Settings`, with a list of sections, each its own
	 * route. The heading lives here so it lands where every other page's does.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import LoremasterIcon from '@lucide/svelte/icons/message-square-quote';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ImageIcon from '@lucide/svelte/icons/image';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import ShapesIcon from '@lucide/svelte/icons/shapes';
	import SlidersIcon from '@lucide/svelte/icons/sliders-horizontal';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import WaypointsIcon from '@lucide/svelte/icons/waypoints';
	import { Page } from '#lib/components/ui/page/index.ts';
	import SectionHeading from '#lib/components/settings/SectionHeading.svelte';
	import SettingsRail, { type SettingsSection } from '#lib/components/settings/SettingsRail.svelte';
	import SettingsShell from '#lib/components/settings/SettingsShell.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.settings);
	const world = $derived(data.current);

	const unset = (id: 'imageStyle' | 'loremasterVoice') =>
		data.setupItems.some((item) => item.id === id && !item.done);

	interface Section extends SettingsSection {
		route: string;
		description?: string;
	}

	const sections = $derived.by<Section[]>(() => {
		const base = resolve(`w/${world.slug}/settings`);
		return [
			{ route: '', label: t.sections.general, icon: SlidersIcon },
			{
				route: '/kinds',
				label: all.universe.kinds.title,
				description: all.universe.kinds.description(world.name),
				icon: ShapesIcon
			},
			{
				route: '/relations',
				label: all.universe.relations.title,
				description: all.universe.relations.description(world.name),
				icon: WaypointsIcon
			},
			{
				route: '/loremaster',
				label: t.sections.loremaster,
				icon: LoremasterIcon,
				todo: unset('loremasterVoice')
			},
			...(data.membershipRole === 'owner'
				? [
						{
							route: '/assistants',
							label: t.sections.assistants,
							description: t.assistants.description,
							icon: PlugIcon
						}
					]
				: []),
			{ route: '/media', label: t.sections.media, icon: ImageIcon, todo: unset('imageStyle') },
			...(world.kind === 'derived'
				? [
						{
							route: '/precedence',
							label: t.precedence.heading,
							description: t.precedence.description(world.name),
							icon: LayersIcon
						}
					]
				: []),
			{
				route: '/export',
				label: t.sections.export,
				icon: DownloadIcon
			},
			{ route: '/delete', label: t.sections.delete, icon: TrashIcon, danger: true }
		].map((section) => ({ ...section, href: `${base}${section.route}` }));
	});

	const current = $derived(
		sections.find((section) => page.route.id === `/w/[universe]/settings${section.route}`) ??
			sections[0]!
	);
</script>

<svelte:head><title>{tabTitle(current.label, world.name)}</title></svelte:head>

<Page
	width="working"
	title={t.heading}
	crumbs={[{ label: world.name, href: resolve(`w/${world.slug}`) }]}
>
	<SettingsShell>
		{#snippet rail()}
			<SettingsRail {sections} label={all.settings.subNavAriaLabel} todoLabel={t.unsetMark} />
		{/snippet}
		<SectionHeading title={current.label} description={current.description} />
		{@render children()}
	</SettingsShell>
</Page>
