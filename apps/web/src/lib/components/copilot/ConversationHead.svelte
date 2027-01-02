<script lang="ts">
	/**
	 * The head of the conversation (LOR-2286), one line on the foot's field and the Ask page
	 * alike: the conversation's name, which opens the past ones, a pencil that starts another and,
	 * where it can be folded, close. With nothing said yet it reads "Conversations", and only
	 * when there are past ones.
	 */
	import { MediaQuery } from 'svelte/reactivity';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import CloseIcon from '@lucide/svelte/icons/x';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { conversationTitle } from '#lib/ask/title.ts';
	import { liveSource } from '#lib/ask/turns.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';
	import {
		conversations,
		deleteWithUndo,
		openConversation,
		readConversations,
		renameTo,
		searchConversations,
		type ConversationLine
	} from './conversations.svelte.ts';
	import { quickAskState } from './quick-ask-state.svelte.ts';

	let {
		world,
		locale,
		onNew,
		onOpened,
		onClose
	}: {
		world: string;
		locale: Locale;
		onNew: () => void;
		/** A past conversation is on screen. */
		onOpened: (id: string) => void;
		/** Where the conversation can be folded away. */
		onClose?: () => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask.talk);

	const shownNow = (lines: ConversationLine[]) =>
		lines.filter((line) => !conversations.leaving.includes(line.id));
	const past = $derived(conversations.world === world ? shownNow(conversations.all) : []);

	const started = $derived(quickAskState.turns.length > 0);
	const name = $derived.by(() => {
		const first = quickAskState.turns[0];
		if (!first) return null;
		const line = past.find((other) => other.id === quickAskState.conversationId);
		if (line) return line.name;
		if (quickAskState.name) return quickAskState.name;
		const cited = (first.record ?? first.sources.map(liveSource)).flatMap((source) =>
			source.slug && source.name ? [source.name] : []
		);
		return conversationTitle(first.question, cited);
	});

	// Read when the head is drawn, and again once an answer has been kept.
	const answered = $derived(quickAskState.turns.filter((turn) => !turn.asking).length);
	$effect(() => {
		void answered;
		void readConversations(world);
	});

	let open = $state(false);
	let query = $state('');
	let found = $state.raw<ConversationLine[] | null>(null);
	let renaming = $state<string | null>(null);
	let panel = $state<HTMLDivElement>();
	/** A phone has the panel as a sheet from its foot. */
	const phone = new MediaQuery('width < 48rem', false);
	/** Where nothing hovers, a row's actions are behind one button that is always there. */
	const touch = new MediaQuery('hover: none', false);

	const lines = $derived(query.trim() && found ? shownNow(found) : past);

	$effect(() => {
		const words = query.trim();
		if (!open || !words) return;
		const timer = setTimeout(async () => {
			const answer = await searchConversations(world, words);
			if (query.trim() === words) found = answer ?? [];
		}, 150);
		return () => clearTimeout(timer);
	});

	function setOpen(next: boolean) {
		open = next;
		if (next) return;
		query = '';
		found = null;
		renaming = null;
	}

	async function pick(line: ConversationLine) {
		if (!(await openConversation(world, line))) return;
		setOpen(false);
		onOpened(line.id);
	}

	const startOfDay = (date: Date) => new Date(date.toDateString()).getTime();
	function day(iso: string): string {
		const date = new Date(iso);
		const ago = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
		if (ago === 0) return t.today;
		if (ago === 1) return t.yesterday;
		// The year only where the day alone could be taken for this year's.
		const year = ago < 300 ? undefined : 'numeric';
		return dateFormat(locale, { day: 'numeric', month: 'long', year }).format(date);
	}

	/** The arrows walk the names, from the search box and back to it. */
	function walk(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		if (renaming !== null) return;
		const stops = [...panel!.querySelectorAll<HTMLElement>('[data-stop]')];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const next = stops[at + (event.key === 'ArrowDown' ? 1 : -1)];
		event.preventDefault();
		next?.focus();
	}

	function finishRename(line: ConversationLine, value: string) {
		if (renaming !== line.id) return;
		renaming = null;
		void renameTo(world, line, value, t);
	}

	function renameKey(event: KeyboardEvent, line: ConversationLine) {
		const input = event.currentTarget as HTMLInputElement;
		if (event.key === 'Enter') {
			event.preventDefault();
			finishRename(line, input.value);
		} else if (event.key === 'Escape') {
			// One thing at a time: the name first, the panel on the next press.
			event.preventDefault();
			event.stopPropagation();
			renaming = null;
		}
	}

	const control =
		'grid size-11 shrink-0 place-items-center rounded-[0.875rem] text-ink-2 hover:bg-panel-2 hover:text-ink';
	const titleClass =
		'flex min-h-11 min-w-0 items-center gap-1.5 rounded-[0.875rem] px-2.5 font-serif text-title font-semibold text-ink hover:bg-panel-2';
</script>

{#snippet title()}
	<span class="truncate">{name ?? t.conversations}</span>
	<ChevronDownIcon
		class={cn('size-4 shrink-0 text-ink-2 motion-safe:transition-transform', open && 'rotate-180')}
		aria-hidden="true"
	/>
{/snippet}

{#snippet list()}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div bind:this={panel} class="grid gap-1.5" onkeydown={walk}>
		<Input
			type="search"
			data-stop
			bind:value={query}
			placeholder={t.search}
			aria-label={t.search}
			autocomplete="off"
		/>
		{#if lines.length === 0}
			<p class="px-2.5 py-2 text-meta text-ink-2" role="status">{t.none}</p>
		{:else}
			<ul class="max-h-[min(20rem,50dvh)] overflow-y-auto overscroll-contain">
				{#each lines as line (line.id)}
					<li class="group flex items-center gap-0.5">
						{#if renaming === line.id}
							<Input
								autofocus
								value={line.name}
								maxlength={120}
								aria-label={t.rename}
								class="my-0.5 flex-1"
								onkeydown={(event: KeyboardEvent) => renameKey(event, line)}
								onblur={(event: FocusEvent) =>
									finishRename(line, (event.currentTarget as HTMLInputElement).value)}
							/>
						{:else}
							<button
								type="button"
								data-stop
								class={cn(
									'flex min-h-11 min-w-0 flex-1 items-baseline gap-3 rounded-[0.875rem] px-2.5 py-2 text-left',
									line.id === quickAskState.conversationId ? 'bg-selected' : 'hover:bg-panel-2'
								)}
								aria-current={line.id === quickAskState.conversationId ? 'true' : undefined}
								onclick={() => void pick(line)}
							>
								<span class="min-w-0 flex-1 truncate font-serif text-body font-semibold text-ink">
									{line.name}
								</span>
								<span
									class={cn(
										'shrink-0 text-meta text-ink-2',
										!touch.current && 'group-focus-within:hidden group-hover:hidden'
									)}
								>
									{day(line.keptAt)}
								</span>
							</button>
							{#if touch.current}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger class={control} aria-label={t.actionsNamed(line.name)}>
										<EllipsisIcon class="size-5" aria-hidden="true" />
									</DropdownMenu.Trigger>
									<!-- The menu would take the focus back from the name being typed. -->
									<DropdownMenu.Content
										align="end"
										onCloseAutoFocus={(event: Event) => event.preventDefault()}
									>
										<DropdownMenu.Item class="min-h-11" onSelect={() => (renaming = line.id)}>
											<PencilIcon class="size-4" aria-hidden="true" />
											{t.rename}
										</DropdownMenu.Item>
										<DropdownMenu.Item
											class="min-h-11"
											onSelect={() => deleteWithUndo(world, line, t)}
										>
											<TrashIcon class="size-4" aria-hidden="true" />
											{t.delete}
										</DropdownMenu.Item>
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{:else}
								<span class="hidden shrink-0 group-focus-within:flex group-hover:flex">
									<button
										type="button"
										class={control}
										aria-label={t.renameNamed(line.name)}
										title={t.rename}
										onclick={() => (renaming = line.id)}
									>
										<PencilIcon class="size-4" aria-hidden="true" />
									</button>
									<button
										type="button"
										class={control}
										aria-label={t.deleteNamed(line.name)}
										title={t.delete}
										onclick={() => deleteWithUndo(world, line, t)}
									>
										<TrashIcon class="size-4" aria-hidden="true" />
									</button>
								</span>
							{/if}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/snippet}

<div class="flex min-w-0 items-center gap-0.5" data-conversation-head>
	{#if started || past.length > 0}
		{#if phone.current}
			<button
				type="button"
				class={titleClass}
				aria-haspopup="dialog"
				aria-expanded={open}
				onclick={() => setOpen(true)}
			>
				{@render title()}
			</button>
			<Sheet.Root {open} onOpenChange={setOpen}>
				<Sheet.Content
					side="bottom"
					closeLabel={t.close}
					onOpenAutoFocus={(event: Event) => {
						// On a name, not on the search box: that would raise the keyboard over the list.
						event.preventDefault();
						panel?.querySelector<HTMLElement>('button[data-stop]')?.focus();
					}}
					class="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
				>
					<Sheet.Header class="pb-0">
						<Sheet.Title>{t.conversations}</Sheet.Title>
					</Sheet.Header>
					{@render list()}
				</Sheet.Content>
			</Sheet.Root>
		{:else}
			<Popover.Root {open} onOpenChange={setOpen}>
				<Popover.Trigger class={titleClass}>{@render title()}</Popover.Trigger>
				<Popover.Content align="start" class="w-[min(25rem,calc(100vw-2rem))] p-2">
					{@render list()}
				</Popover.Content>
			</Popover.Root>
		{/if}
	{/if}
	<span class="flex-1"></span>
	{#if started}
		<button
			type="button"
			class={control}
			aria-label={t.newConversation}
			title={t.newConversation}
			onclick={onNew}
		>
			<SquarePenIcon class="size-5" aria-hidden="true" />
		</button>
	{/if}
	{#if onClose}
		<button type="button" class={control} aria-label={t.close} onclick={onClose}>
			<CloseIcon class="size-5" aria-hidden="true" />
		</button>
	{/if}
</div>
