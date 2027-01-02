<script lang="ts">
	/**
	 * G4 = A: the always-visible toolbar, as LOR-2264's drawing has it: words where a word is
	 * shorter than a picture, icons with their name in a tooltip and in `aria-label` for the rest
	 * (round twelve, Q4). One tab stop: the arrows move along it. No button takes the focus from a
	 * pointer, so the caret stays in the text and a phone's keyboard stays up.
	 */
	import ListIcon from '@lucide/svelte/icons/list';
	import TableIcon from '@lucide/svelte/icons/table';
	import ImageIcon from '@lucide/svelte/icons/image';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import UndoIcon from '@lucide/svelte/icons/undo-2';
	import RedoIcon from '@lucide/svelte/icons/redo-2';
	import type { Snippet } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';

	export type FormatCommand =
		'heading' | 'bold' | 'italic' | 'list' | 'table' | 'image' | 'link' | 'hide' | 'undo' | 'redo';

	let {
		onCommand,
		locale,
		imageInsertEnabled = false,
		hideable = true,
		wrap = false,
		pressed = {},
		link
	}: {
		onCommand: (command: FormatCommand) => void;
		locale: Locale;
		/** Only where there is an entry whose pictures to pick from (#253). */
		imageInsertEnabled?: boolean;
		/** False where players never read the text anyway: a rules page. */
		hideable?: boolean;
		/** In a boxed editor, whose column is narrow, the row breaks instead of scrolling. */
		wrap?: boolean;
		/** What the caret stands in. */
		pressed?: { heading?: boolean; list?: boolean; hide?: boolean };
		/** The link button with its form, which the editor owns. */
		link: Snippet<[Record<string, unknown>]>;
	} = $props();
	const t = $derived(messages(locale).entry);

	const TOOL =
		'inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-3 text-body font-semibold whitespace-nowrap text-ink transition-colors hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:bg-panel-2';

	let bar: HTMLDivElement | undefined = $state();
	/** Which button the Tab key lands on. */
	let current = $state('heading');

	const item = (id: string) => ({
		type: 'button' as const,
		'data-tool': id,
		tabindex: current === id ? 0 : -1,
		onfocus: () => (current = id),
		onmousedown: (event: MouseEvent) => event.preventDefault()
	});

	function onKeydown(event: KeyboardEvent): void {
		const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
		if (step === undefined || !bar) return;
		const tools = [...bar.querySelectorAll<HTMLElement>('[data-tool]')].filter(
			(tool) => tool.offsetParent !== null
		);
		const at = tools.indexOf(document.activeElement as HTMLElement);
		if (at < 0) return;
		event.preventDefault();
		const next = Number.isFinite(step)
			? (at + step + tools.length) % tools.length
			: step < 0
				? 0
				: tools.length - 1;
		tools[next]!.focus();
	}
</script>

{#snippet icon(id: FormatCommand, Icon: typeof ListIcon, name: string, extra: string = '')}
	<Tooltip.Root>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					{...item(id)}
					class={[TOOL, extra]}
					aria-label={name}
					aria-pressed={id === 'list' ? !!pressed.list : undefined}
					onclick={() => onCommand(id)}
				>
					<Icon aria-hidden="true" class="size-5" />
				</button>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content>{name}</Tooltip.Content>
	</Tooltip.Root>
{/snippet}

<Tooltip.Provider delayDuration={400}>
	<!-- svelte-ignore a11y_interactive_supports_focus -->
	<div
		bind:this={bar}
		class={[
			'mx-auto flex items-center gap-1 bg-inherit',
			wrap ? 'flex-wrap justify-center' : 'w-max'
		]}
		role="toolbar"
		aria-label={t.toolbar.ariaLabel}
		onkeydown={onKeydown}
	>
		<button
			{...item('heading')}
			class={TOOL}
			aria-pressed={!!pressed.heading}
			onclick={() => onCommand('heading')}
		>
			{t.toolbar.heading}
		</button>
		<button
			{...item('bold')}
			class={[TOOL, 'font-bold']}
			aria-label={t.toolbar.bold}
			onclick={() => onCommand('bold')}
		>
			<span aria-hidden="true">{t.toolbar.boldGlyph}</span>
		</button>
		<button
			{...item('italic')}
			class={[TOOL, 'font-serif italic']}
			aria-label={t.toolbar.italic}
			onclick={() => onCommand('italic')}
		>
			<span aria-hidden="true">{t.toolbar.italicGlyph}</span>
		</button>
		<!-- Third, so that it is on the row a phone shows before any scrolling. -->
		{@render link(item('link'))}
		{@render icon('list', ListIcon, t.toolbar.list)}
		{@render icon('table', TableIcon, t.toolbar.table)}
		{#if imageInsertEnabled}
			{@render icon('image', ImageIcon, t.editor.image)}
		{/if}
		<!-- A phone has no key for it. -->
		{@render icon('undo', UndoIcon, t.toolbar.undo, 'sm:hidden')}
		{@render icon('redo', RedoIcon, t.toolbar.redo, 'sm:hidden')}
		<!-- Hiding stays in sight on a phone, where the rest of the row scrolls under a faded
		     edge. One word whether the lines are secret or not, so the row never moves. -->
		{#if hideable}
			<div
				class="sticky right-0 flex items-center bg-inherit before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:w-8 before:bg-inherit before:[mask-image:linear-gradient(to_right,transparent,black)] sm:before:hidden"
			>
				<div class="mx-1 h-6 w-px shrink-0 bg-line-2" role="separator"></div>
				<button
					{...item('hide')}
					class={[TOOL, 'gap-2']}
					aria-pressed={!!pressed.hide}
					title={t.toolbar.secretHint}
					onclick={() => onCommand('hide')}
				>
					{#if pressed.hide}
						<EyeIcon aria-hidden="true" class="size-5" />
					{:else}
						<EyeOffIcon aria-hidden="true" class="size-5" />
					{/if}
					<span class="max-sm:sr-only">{t.toolbar.secret}</span>
				</button>
			</div>
		{/if}
	</div>
</Tooltip.Provider>
