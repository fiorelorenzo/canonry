<script lang="ts">
	/**
	 * The writing room (LOR-2264): the whole window for one text. A bar with the way out, the name
	 * and Save; under it the text on a reading measure, with the editor's toolbar over it. Nothing
	 * else of the app is reachable while it is open. Esc leaves (a menu closes first), `mod+s`
	 * saves, and on a phone the room ends where the keyboard starts.
	 */
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import PlayersPreview, { type PlayersText } from './PlayersPreview.svelte';
	import type { Snippet } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isDismissKey, matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { watchKeyboard } from '#lib/utils/keyboard-inset.ts';
	import { Button } from '#lib/components/ui/button/index.ts';

	let {
		locale,
		title,
		saving,
		saveDisabled = false,

		onSave,
		onLeave,
		price,
		players,
		children,
		aside
	}: {
		locale: Locale;
		/** The name in the bar, and the room's heading. */
		title: string;
		saving: boolean;
		saveDisabled?: boolean;
		onSave: () => void;
		onLeave: () => void;
		/** What a save costs, drawn in the button. */
		price?: Snippet;
		/** An entry's text, which the room's menu shows as the players read it. */
		players?: PlayersText;
		children: Snippet;
		/** What the margin says about the text: beside it where there is room, under it else. */
		aside?: Snippet;
	} = $props();
	const t = $derived(messages(locale).entry);

	const saveShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'save')!;
	let room: HTMLElement | undefined = $state();
	let asPlayers = $state(false);

	let covered = $state(0);
	let offset = $state(0);
	$effect(() =>
		watchKeyboard((height, top) => {
			covered = height;
			offset = top;
		})
	);

	/** Everything beside the room and its ancestors, out of reach of keys, pointer and reader
	 * while it is open. Dialogs opened later are added after it, and toasts stay. */
	function isolate(node: HTMLElement) {
		const inerted: HTMLElement[] = [];
		for (let here = node; here.parentElement && here !== document.body; here = here.parentElement) {
			for (const sibling of here.parentElement.children) {
				if (sibling === here || !(sibling instanceof HTMLElement) || sibling.inert) continue;
				if (sibling.matches('[data-toaster], script, style')) continue;
				sibling.inert = true;
				inerted.push(sibling);
			}
		}
		return () => {
			for (const element of inerted) element.inert = false;
		};
	}

	/** Keys pressed in the room, or with the focus nowhere: not in a dialog opened over it. */
	const ours = (target: EventTarget | null) =>
		target === document.body || (target instanceof Node && room?.contains(target) === true);

	function onKeydown(event: KeyboardEvent): void {
		if (event.isComposing) return;
		if (matchesShortcut(event, saveShortcut)) {
			event.preventDefault();
			// A held key saves once: after a refusal its repeat would answer a question unread.
			if (!saving && !saveDisabled && !event.repeat) onSave();
		} else if (isDismissKey(event) && !event.defaultPrevented && ours(event.target)) {
			event.preventDefault();
			onLeave();
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<div
	bind:this={room}
	{@attach isolate}
	class="fixed inset-x-0 z-40 flex flex-col bg-panel"
	style="top: {offset}px; bottom: {covered}px"
	data-writing-room
>
	<header class="flex shrink-0 items-center gap-2 px-3 py-2 sm:px-5 sm:py-3">
		<Button type="button" variant="ghost" disabled={saving} onclick={onLeave}>
			{t.page.cancel}
		</Button>
		<h1
			class="min-w-0 truncate font-display text-title font-semibold text-ink max-sm:sr-only sm:ml-2"
			data-title-anchor="write"
		>
			{title}
		</h1>
		<div class="ml-auto flex shrink-0 items-center gap-1">
			{#if players}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="ghost" size="icon" aria-label={t.room.more}>
								<EllipsisIcon aria-hidden="true" class="size-5" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onSelect={() => (asPlayers = true)}>
							{t.room.asPlayers}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
			<Button
				type="button"
				busy={saving}
				busyLabel={t.editor.saving}
				disabled={saveDisabled}
				aria-keyshortcuts="Control+S Meta+S"
				onclick={onSave}
			>
				{t.editor.save}
				{@render price?.()}
			</Button>
		</div>
	</header>

	<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5" data-room-scroll>
		<div
			class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,45rem)_minmax(0,1fr)] xl:gap-6"
		>
			<div class="mx-auto w-full max-w-180 min-w-0 pb-24 xl:col-start-2">
				{@render children()}
			</div>
			{#if aside}
				<aside
					class="mx-auto w-full max-w-180 space-y-4 pb-8 empty:hidden xl:col-start-3 xl:row-start-1 xl:max-w-80 xl:self-start xl:pt-16"
				>
					{@render aside()}
				</aside>
			{/if}
		</div>
	</div>
</div>

{#if players}
	<PlayersPreview bind:open={asPlayers} text={players} {locale} />
{/if}
