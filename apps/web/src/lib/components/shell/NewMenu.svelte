<!--
	LOR-2287: "Nuovo", one press from every page of a world: an entry, a session, a rules page, or
	notes to bring in. A row of the rail, or the plus of the phone's header.
-->
<script lang="ts">
	import DicesIcon from '@lucide/svelte/icons/dices';
	import PenLineIcon from '@lucide/svelte/icons/pen-line';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import { resolve } from '$app/paths';
	import { prepareSession } from '#lib/components/sessions/prepare.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import RailTip from './RailTip.svelte';

	let {
		slug,
		locale,
		variant,
		open: railOpen = true
	}: {
		slug: string;
		locale: Locale;
		variant: 'rail' | 'header';
		/** The rail is open; folded, its word is a tooltip. */
		open?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.create);
	let menuOpen = $state(false);
</script>

{#snippet inside()}
	<PlusIcon class="size-5 flex-none" aria-hidden="true" />
{/snippet}

<DropdownMenu.Root bind:open={menuOpen}>
	{#if variant === 'rail'}
		<RailTip label={t.label} disabled={railOpen || menuOpen}>
			{#snippet control(props)}
				<DropdownMenu.Trigger
					{...props}
					class="flex min-h-12 w-full items-center justify-center gap-2.5 overflow-hidden rounded-md bg-panel px-3 text-body font-semibold text-ink transition-all hover:bg-frame-2 active:scale-[0.96] rail-closed:gap-0 rail-closed:px-0 pointer-coarse:rail-closed:min-h-14 pointer-coarse:rail-closed:flex-col pointer-coarse:rail-closed:text-meta [@media(max-height:50rem)]:min-h-11"
					data-new
				>
					{@render inside()}
					<span class="rail-closed:sr-only pointer-coarse:rail-closed:not-sr-only">{t.label}</span>
				</DropdownMenu.Trigger>
			{/snippet}
		</RailTip>
	{:else}
		<DropdownMenu.Trigger
			class="grid size-11 flex-none place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-[0.92]"
			aria-label={t.label}
			data-new
		>
			{@render inside()}
		</DropdownMenu.Trigger>
	{/if}
	<DropdownMenu.Content align={variant === 'rail' ? 'start' : 'end'} class="w-60">
		<DropdownMenu.Item>
			{#snippet child({ props })}
				<a href={resolve(`w/${slug}/entries/new`)} {...props}>
					<PenLineIcon aria-hidden="true" class="size-4.5" />{t.entry}
				</a>
			{/snippet}
		</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={() => void prepareSession(slug, locale)}>
			<DicesIcon aria-hidden="true" class="size-4.5" />{t.session}
		</DropdownMenu.Item>
		<DropdownMenu.Item>
			{#snippet child({ props })}
				<a href={resolve(`w/${slug}/rules/new`)} {...props}>
					<ScrollTextIcon aria-hidden="true" class="size-4.5" />{t.rulesPage}
				</a>
			{/snippet}
		</DropdownMenu.Item>
		<DropdownMenu.Separator />
		<DropdownMenu.Item>
			{#snippet child({ props })}
				<a href={resolve(`w/${slug}/import`)} {...props}>
					<UploadIcon aria-hidden="true" class="size-4.5" />{t.import}
				</a>
			{/snippet}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
