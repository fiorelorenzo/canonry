<script lang="ts">
	/**
	 * LOR-2263: the entry's name as its heading, changed where it is read. Pressing it opens it
	 * for writing; Enter or leaving the field renames, Escape puts it back. A refusal (the name is
	 * another entry's) keeps what was typed and says whose it is.
	 */
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { MAX_NAME_CHARS } from '#lib/bounds.ts';
	import { postAction } from './post-action.ts';
	import type { EntryRename } from '@canonry/db';

	let {
		name,
		universeSlug,
		locale,
		class: className,
		onRenamed
	}: {
		name: string;
		universeSlug: string;
		locale: Locale;
		/** The heading's type. */
		class: string;
		onRenamed: (rename: EntryRename) => void;
	} = $props();
	let t = $derived(messages(locale));

	let editing = $state(false);
	let typed = $state('');
	let saving = $state(false);
	let refused = $state<{ words: string; existing?: { slug: string; name: string } } | null>(null);
	let field = $state<HTMLTextAreaElement | null>(null);
	let button = $state<HTMLButtonElement | null>(null);

	async function open(): Promise<void> {
		typed = name;
		refused = null;
		editing = true;
		await tick();
		field?.focus();
		field?.select();
	}

	async function close(): Promise<void> {
		const held = document.activeElement === field;
		editing = false;
		refused = null;
		await tick();
		if (held) button?.focus();
	}

	async function submit(): Promise<void> {
		if (saving || !editing) return;
		const wanted = typed.replace(/\s+/g, ' ').trim();
		if (!wanted || wanted === name) return void close();
		saving = true;
		const posted = await postAction<{
			renamed: EntryRename;
			nameError: string;
			existing: { slug: string; name: string };
		}>('rename', [['name', wanted]]);
		saving = false;
		if (posted.ok) {
			await close();
			onRenamed(posted.data.renamed);
		} else {
			refused = {
				words: posted.data?.nameError ?? t.entry.links.failed,
				existing: posted.data?.existing
			};
		}
	}

	function onkeydown(event: KeyboardEvent): void {
		// The page's own shortcuts (Save) are not this field's.
		event.stopPropagation();
		if (event.key === 'Enter') {
			event.preventDefault();
			void submit();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			void close();
		}
	}
</script>

<div class="min-w-0 flex-1">
	{#if editing}
		<textarea
			bind:this={field}
			bind:value={typed}
			rows="1"
			maxlength={MAX_NAME_CHARS}
			readonly={saving}
			aria-label={t.entry.identity.nameLabel}
			aria-invalid={refused ? 'true' : undefined}
			aria-describedby={refused ? 'entry-name-refused' : undefined}
			class={[
				className,
				'-ml-3 field-sizing-content w-[calc(100%+0.75rem)] resize-none rounded-lg bg-panel-2 px-3 py-0.5 ring-2 ring-edge outline-none ring-inset'
			]}
			{onkeydown}
			onblur={() => {
				// A refused name stays as typed until it is changed or given up.
				if (!refused) void submit();
			}}
			oninput={() => (refused = null)}></textarea>
		{#if refused}
			<p id="entry-name-refused" class="mt-1 text-meta font-medium text-danger" role="alert">
				{refused.words}
				{#if refused.existing}
					<InlineLink href={resolve(`w/${universeSlug}/e/${refused.existing.slug}`)}>
						{t.universe.index.newEntry.openExisting(refused.existing.name)}
					</InlineLink>
				{/if}
			</p>
		{/if}
	{:else}
		<h1 class={className}>
			<button
				bind:this={button}
				type="button"
				class="-ml-3 max-w-[calc(100%+0.75rem)] cursor-text rounded-lg px-3 py-0.5 text-left text-balance [overflow-wrap:anywhere] transition-colors hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				title={t.entry.identity.rename(name)}
				onclick={() => void open()}
			>
				{name}
			</button>
		</h1>
	{/if}
</div>
