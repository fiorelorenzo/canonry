<script lang="ts">
	/**
	 * The table screen's own settings, behind a menu: one stray tap on a bare button floods a
	 * dim room with light (LOR-2253).
	 */
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { TableTheme } from '#lib/theme.ts';

	let {
		theme,
		locale,
		onToggleTheme
	}: { theme: TableTheme; locale: Locale; onToggleTheme: () => void } = $props();

	const t = $derived(messages(locale).table);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="secondary"
				size="icon"
				class="size-12"
				aria-label={t.menu}
				title={t.menu}
			>
				<EllipsisIcon aria-hidden="true" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-auto whitespace-nowrap">
		<DropdownMenu.Item class="min-h-11" onSelect={onToggleTheme}>
			{#if theme === 'dark'}
				<SunIcon aria-hidden="true" />{t.theme.toLight}
			{:else}
				<MoonIcon aria-hidden="true" />{t.theme.toDark}
			{/if}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
