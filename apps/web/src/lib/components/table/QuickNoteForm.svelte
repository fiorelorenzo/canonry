<script lang="ts">
	/**
	 * Issue #80: a quick note taken at the table becomes a proposal, never a direct write,
	 * and is marked as one - that is guardrail 1 at the table. This form only picks a target
	 * and types text; `/table/notes` (server) is what turns it into a pending `update`
	 * proposal, and the confirmation here says "saved as a proposal", never "saved".
	 *
	 * Issue #286, decision O4 = B: the target is the GM's own data, so it is the combobox with
	 * search. This is the call site the decision picked out as the one worth the third control,
	 * because the list is uncapped and this is the one place in the product where the reader is
	 * at a table with players waiting.
	 *
	 * LOR-2253: what is typed belongs to the page's outbox, not to this form, which only shows
	 * it. A send that does not arrive leaves the words here and says so.
	 *
	 * **Without JavaScript this form does nothing, on purpose, and that has not changed.**
	 * It has no `action` and never had one: `onsubmit` cancels the event and the page posts
	 * the note over `fetch`. The whole surface is behind a client-side toggle, so there is no
	 * `<noscript>` fallback here and nothing for one to post to.
	 */
	import { MAX_NOTE_CHARS } from '#lib/bounds.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Combobox } from '#lib/components/ui/combobox/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import type { NoteDraft } from './note-outbox.svelte.ts';
	import type { EntityRef } from './types';

	let {
		targets,
		draft,
		sessionId = null,
		locale,
		pending = false,
		onEdit,
		onSubmit,
		onCancel
	}: {
		/** The first is the one a note is about unless another is chosen. */
		targets: EntityRef[];
		draft: NoteDraft;
		/** The running session among them, named as this session. */
		sessionId?: string | null;
		locale: Locale;
		/** #497 (V11): true while the parent's own `fetch` to `/table/notes` is in
		 * flight. */
		pending?: boolean;
		onEdit: (change: Partial<NoteDraft>) => void;
		onSubmit: () => void;
		onCancel: () => void;
	} = $props();

	const t = $derived(messages(locale).table.quickNoteForm);
	const tControls = $derived(messages(locale).controls);

	function label(target: EntityRef): string {
		const name = target.onlyYou ? messages(locale).table.onlyYouNamed(target.name) : target.name;
		return target.id === sessionId ? t.thisSession(name) : name;
	}

	const chosen = $derived(draft.targetEntityId ?? targets[0]?.id ?? null);

	// An entry kept from before the list is back is still named.
	const targetOptions = $derived([
		...targets.map((target) => ({ value: target.id, label: label(target) })),
		...(draft.targetEntityId && !targets.some((target) => target.id === draft.targetEntityId)
			? [{ value: draft.targetEntityId, label: draft.targetName }]
			: [])
	]);

	function choose(id: string | null) {
		onEdit({
			targetEntityId: id,
			targetName: targetOptions.find((option) => option.value === id)?.label ?? ''
		});
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!draft.note.trim() || !chosen) return;
		if (chosen !== draft.targetEntityId) choose(chosen);
		onSubmit();
	}
</script>

<form
	onsubmit={submit}
	class="flex flex-col gap-2.5 rounded-surface bg-panel p-4"
	aria-label={t.formLabel}
>
	<p class="text-meta text-muted">
		{t.disclaimer}
	</p>
	<div class="flex flex-col gap-1">
		<label for="table-note-target" class="text-body font-semibold text-ink">
			{t.about}
		</label>
		<Combobox
			id="table-note-target"
			bind:value={() => chosen, choose}
			options={targetOptions}
			placeholder={t.about}
			searchPlaceholder={tControls.search}
			emptyText={tControls.noMatch}
		/>
	</div>
	<div class="flex flex-col gap-1">
		<label for="table-note-text" class="text-body font-semibold text-ink">
			{t.note}
		</label>
		<Textarea
			id="table-note-text"
			bind:value={() => draft.note, (note) => onEdit({ note })}
			rows={3}
			maxlength={MAX_NOTE_CHARS}
			placeholder={t.notePlaceholder}
		/>
	</div>
	{#if draft.failed !== null}
		<Notice tone="danger" role="alert">{t.notSaved(draft.failed)}</Notice>
	{/if}
	<!-- The send button is as wide as its busy words, which on a phone leaves Cancel no room. -->
	<div class="flex flex-wrap justify-end gap-2">
		<Button type="button" variant="secondary" class="h-11" onclick={onCancel}>
			{t.cancel}
		</Button>
		<Button
			type="submit"
			class="h-11"
			disabled={!chosen}
			busy={pending}
			busyLabel={t.savingAsProposal}
		>
			{draft.failed !== null ? t.tryAgain : t.saveAsProposal}
		</Button>
	</div>
</form>
