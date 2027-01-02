<script lang="ts">
	/**
	 * The foot of the rail (#143, I5 = B; LOR-2287): the person's name with their credits, and the
	 * menu of what is theirs or rarely wanted: credits, the world's settings, the account, the
	 * theme, the guide and the way out. The whole row opens the menu, whose first line leads to the
	 * credits (LOR-2291). Language, keys and export are sections of the account.
	 *
	 * Built on `dropdown-menu` (I9 = C), so focus, Escape and the outside click come from bits-ui.
	 * Privacy and terms stay a line of the menu: guardrail 5's "stated plainly" holds from every
	 * page.
	 */
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import SettingsIcon from '@lucide/svelte/icons/sliders-horizontal';
	import SunMoonIcon from '@lucide/svelte/icons/sun-moon';
	import UserIcon from '@lucide/svelte/icons/user';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { keepTheme } from '#lib/command/set-theme.ts';
	import CreditIcon from '#lib/components/credits/CreditIcon.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { messages, numberFormat, type Locale } from '#lib/i18n/index.ts';
	import { TERMS_URL } from '#lib/terms.ts';
	import type { ThemePreference } from '#lib/theme.ts';
	import { cn } from '#lib/utils/cn.js';
	import { nearlySpent } from './quota.ts';
	import RailTip from './RailTip.svelte';
	import { signOut } from './sign-out.ts';
	import type { ShellQuota } from './types';

	let {
		user,
		locale,
		universeSlug,
		compact = false,
		quota,
		unsetSetup
	}: {
		user: { name: string };
		locale: Locale;
		/** Null with no world selected: there are no world settings to offer then. */
		universeSlug: string | null;
		/** The rail is folded: the initials alone, named by a tooltip (`rail-closed:`). */
		compact?: boolean;
		/** Null before the account has a world to spend in (#201). */
		quota: ShellQuota | null;
		/** What the world's setup still lacks (issue #379, R4). */
		unsetSetup: number;
	} = $props();

	const t = $derived(messages(locale).shell);
	const settingsT = $derived(messages(locale).settings);
	const themePreference = $derived(
		(page.data as { themePreference: ThemePreference }).themePreference
	);

	let menuOpen = $state(false);
	let signingOut = $state(false);

	async function onSignOut() {
		signingOut = true;
		await signOut();
		signingOut = false;
	}

	const initials = $derived(
		user.name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((part) => part[0]?.toUpperCase() ?? '')
			.join('') || '?'
	);
	const onSettings = $derived(page.route.id?.startsWith('/w/[universe]/settings') ?? false);
	const warn = $derived(unsetSetup > 0 || (quota !== null && nearlySpent(quota).length > 0));
	const THEMES = ['light', 'dark', 'system'] as const;
</script>

<div
	class={cn(
		'relative flex min-h-14 items-center gap-2.5 rounded-lg px-2 rail-closed:px-0',
		onSettings ? 'bg-panel' : 'hover:bg-frame'
	)}
>
	<DropdownMenu.Root bind:open={menuOpen}>
		<RailTip label={user.name} disabled={!compact || menuOpen}>
			{#snippet control(props)}
				<!-- The whole row opens the menu. -->
				<DropdownMenu.Trigger
					{...props}
					class="absolute inset-0 rounded-lg"
					aria-label={t.accountMenu.open(user.name)}
					aria-current={onSettings ? 'true' : undefined}
				/>
			{/snippet}
		</RailTip>
		<DropdownMenu.Content align="start" class="w-72">
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href={resolve('settings/billing')} {...props}>
						<CreditIcon />
						{t.accountMenu.credits}
						{#if quota}
							<span class="ml-auto text-meta text-muted tabular-nums">
								{numberFormat(locale, { useGrouping: 'always' }).format(
									Math.floor(quota.remaining)
								)}
							</span>
						{/if}
					</a>
				{/snippet}
			</DropdownMenu.Item>
			{#if universeSlug}
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a href={resolve(`w/${universeSlug}/settings`)} {...props}>
							<SettingsIcon aria-hidden="true" class="size-4.5" />
							{t.accountMenu.worldSettings}
							{#if unsetSetup > 0}
								<span class="ml-auto rounded-full bg-warn-bg px-2 text-meta text-warn">
									<span aria-hidden="true">{unsetSetup}</span>
									<span class="sr-only">{t.sidebar.setupWarning(unsetSetup)}</span>
								</span>
							{/if}
						</a>
					{/snippet}
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href={resolve('settings/account')} {...props}>
						<UserIcon aria-hidden="true" class="size-4.5" />
						{t.accountMenu.account}
					</a>
				{/snippet}
			</DropdownMenu.Item>
			<DropdownMenu.Sub>
				<DropdownMenu.SubTrigger>
					<SunMoonIcon aria-hidden="true" class="size-4.5" />
					{t.accountMenu.theme}
					<span class="ml-auto text-meta text-muted">
						{settingsT.appearance[themePreference]}
					</span>
				</DropdownMenu.SubTrigger>
				<DropdownMenu.SubContent>
					<DropdownMenu.RadioGroup
						value={themePreference}
						onValueChange={(value) => void keepTheme(value as ThemePreference)}
					>
						{#each THEMES as theme (theme)}
							<DropdownMenu.RadioItem value={theme}>
								{settingsT.appearance[theme]}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.SubContent>
			</DropdownMenu.Sub>
			<DropdownMenu.Separator />
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href={resolve('docs')} {...props}>
						<BookOpenIcon aria-hidden="true" class="size-4.5" />
						{messages(locale).auth.footer.docs}
					</a>
				{/snippet}
			</DropdownMenu.Item>
			<DropdownMenu.Item disabled={signingOut} onSelect={() => void onSignOut()}>
				<LogOutIcon aria-hidden="true" class="size-4.5" />
				{signingOut ? t.signingOut : t.signOut}
			</DropdownMenu.Item>
			<div class="flex gap-1 pt-1">
				<DropdownMenu.Item class="text-meta text-muted">
					{#snippet child({ props })}
						<a href={resolve('privacy')} {...props}>{messages(locale).auth.footer.privacy}</a>
					{/snippet}
				</DropdownMenu.Item>
				<DropdownMenu.Item class="text-meta text-muted">
					{#snippet child({ props })}
						<a href={TERMS_URL[locale]} rel="external" {...props}>
							{messages(locale).auth.footer.terms}
						</a>
					{/snippet}
				</DropdownMenu.Item>
			</div>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	<span
		aria-hidden="true"
		class="pointer-events-none relative flex size-8.5 flex-none items-center justify-center rounded-full bg-selected text-meta font-semibold text-ink rail-closed:mx-auto"
	>
		{initials}
		{#if warn}
			<span class="absolute top-0 right-0 hidden size-2.5 rounded-full bg-warn rail-closed:block"
			></span>
		{/if}
	</span>
	<span class="pointer-events-none relative flex min-w-0 flex-1 flex-col rail-closed:hidden">
		<span class="truncate text-body font-semibold text-ink">{user.name}</span>
		{#if quota}
			{@const remaining = Math.floor(quota.remaining)}
			<span
				class={[
					'flex items-center gap-1 text-meta font-semibold tabular-nums',
					nearlySpent(quota).length ? 'text-warn' : 'text-ink'
				]}
			>
				<CreditIcon />
				{numberFormat(locale, { useGrouping: 'always' }).format(remaining)}
				{messages(locale).credits.unit(remaining)}
			</span>
		{/if}
	</span>
</div>
