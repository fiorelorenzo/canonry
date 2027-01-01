<script lang="ts">
	/**
	 * The account's settings (RD13): the same list-and-section page as the world's, `Account`
	 * for the person. The heading lives here so it lands where every other page's does.
	 *
	 * No `<main>` for a signed-in reader, whose shell draws it; a signed-out visitor, whom no
	 * pane redirects, gets one from here (#491), so there is always exactly one.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import CoinsIcon from '@lucide/svelte/icons/coins';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import KeyIcon from '@lucide/svelte/icons/key-round';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import ShieldIcon from '@lucide/svelte/icons/shield';
	import SunMoonIcon from '@lucide/svelte/icons/sun-moon';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import UserIcon from '@lucide/svelte/icons/user';
	import { Page } from '#lib/components/ui/page/index.ts';
	import SectionHeading from '#lib/components/settings/SectionHeading.svelte';
	import SettingsRail, { type SettingsSection } from '#lib/components/settings/SettingsRail.svelte';
	import SettingsShell from '#lib/components/settings/SettingsShell.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { children }: { children: Snippet } = $props();

	const data = $derived(page.data as { locale: Locale; user?: { email: string } | null });
	const all = $derived(messages(data.locale));
	const t = $derived(all.settings);

	interface Section extends SettingsSection {
		route: string;
		description?: string;
	}

	const sections = $derived.by<Section[]>(() => [
		{
			route: '/settings/account',
			href: resolve('settings/account'),
			label: t.sections.profile,
			icon: UserIcon
		},
		{
			route: '/settings/appearance',
			href: resolve('settings/appearance'),
			label: t.appearance.title,
			description: t.appearance.description,
			icon: SunMoonIcon
		},
		{
			route: '/settings/language',
			href: resolve('settings/language'),
			label: t.language.title,
			description: t.language.description,
			icon: LanguagesIcon
		},
		{
			route: '/settings/billing',
			href: resolve('settings/billing'),
			label: t.billing.title,
			icon: CoinsIcon
		},
		{ route: '/settings/keys', href: resolve('settings/keys'), label: t.keys.title, icon: KeyIcon },
		{
			route: '/settings/export',
			href: resolve('settings/export'),
			label: t.export.title,
			icon: DownloadIcon
		},
		{
			route: '/settings/delete',
			href: resolve('settings/delete'),
			label: t.sections.delete,
			icon: TrashIcon,
			danger: true
		},
		{
			route: '/docs',
			href: resolve('docs'),
			label: t.sections.docs,
			icon: BookOpenIcon,
			apart: true
		},
		{
			route: '/privacy',
			href: resolve('privacy'),
			label: t.sections.privacy,
			icon: ShieldIcon,
			apart: true
		}
	]);

	const current = $derived(sections.find((section) => section.route === page.route.id));
</script>

<svelte:head><title>{tabTitle(current?.label ?? t.heading)}</title></svelte:head>

<svelte:element
	this={data.user ? 'div' : 'main'}
	id={data.user ? undefined : 'main'}
	class={data.user ? undefined : 'px-4 md:px-8'}
>
	<Page
		width="working"
		title={t.heading}
		description={data.user ? t.subtitle(data.user.email) : undefined}
	>
		<SettingsShell>
			{#snippet rail()}
				<SettingsRail {sections} label={t.subNavAriaLabel} />
			{/snippet}
			<SectionHeading title={current?.label ?? t.heading} description={current?.description} />
			<div class="[&>*:first-child]:mt-0">
				{@render children()}
			</div>
		</SettingsShell>
	</Page>
</svelte:element>
