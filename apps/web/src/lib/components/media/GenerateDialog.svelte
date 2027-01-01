<script lang="ts">
	/**
	 * The confirm before a picture is paid for (F1, G11): a new picture of the entry, or, when
	 * `retouchSource` is set, that picture plus the GM's words (LOR-2265). Both say what the
	 * press costs.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { MAX_INSTRUCTION_CHARS } from '#lib/bounds.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Dialog, DialogContent, DialogTitle } from '#lib/components/ui/dialog/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import RefusedNotice from './RefusedNotice.svelte';

	let {
		open = $bindable(false),
		entityName,
		price,
		configured,
		busy,
		onConfirm,
		locale,
		retouchSource = null,
		refused = null
	}: {
		open?: boolean;
		entityName: string;
		price: number;
		/** Whether a picture model is set up at all. */
		configured: boolean;
		busy: boolean;
		/** The words of a retouch; nothing for a new picture. */
		onConfirm: (instruction?: string) => void;
		locale: Locale;
		/** The picture being retouched, or null for a new one. */
		retouchSource?: { id: string; imageUrl: string } | null;
		/** Why the last try gave no picture. */
		refused?: { words: string; outOfCredits: boolean } | null;
	} = $props();
	let t = $derived(messages(locale));

	let instruction = $state('');

	// The gallery stays mounted across entries, so the words start empty at every opening.
	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) instruction = '';
		wasOpen = open;
	});

	let action = $derived(
		retouchSource ? t.entry.media.retouch.action : t.entry.media.generateAction
	);
</script>

<Dialog bind:open>
	<DialogContent
		closeLabel={t.entry.media.cancel}
		class="max-w-md rounded-surface bg-panel p-0 text-ink"
	>
		<div class="p-5">
			<DialogTitle class="text-title font-semibold text-ink">
				{retouchSource
					? t.entry.media.retouch.dialogTitle(entityName)
					: t.entry.media.dialogTitle(entityName)}
			</DialogTitle>

			{#if retouchSource}
				<p class="mt-2 text-meta text-muted">{t.entry.media.retouch.hint}</p>
				<div class="mt-3 flex gap-3">
					<img
						src={retouchSource.imageUrl}
						alt=""
						class="size-20 shrink-0 rounded-lg object-cover"
					/>
					<div class="flex-1">
						<label class="block text-meta font-medium text-ink-2" for="retouch-instruction">
							{t.entry.media.retouch.instructionLabel}
						</label>
						<Textarea
							id="retouch-instruction"
							bind:value={instruction}
							rows={3}
							class="mt-1"
							maxlength={MAX_INSTRUCTION_CHARS}
							placeholder={t.entry.media.retouch.instructionPlaceholder}
						/>
					</div>
				</div>
			{:else}
				<p class="mt-3 text-meta text-muted">{t.entry.media.privateHint}</p>
			{/if}

			{#if !configured}
				<p class="mt-3 text-meta text-ink-2">{t.entry.media.notConfigured}</p>
			{/if}

			{#if refused}
				<RefusedNotice {refused} {locale} />
			{/if}

			<div class="mt-4 flex gap-2">
				<Button
					{busy}
					busyLabel={retouchSource ? t.entry.media.retouch.retouching : t.entry.media.generating}
					disabled={!configured || (retouchSource !== null && !instruction.trim())}
					onclick={() => onConfirm(retouchSource ? instruction.trim() : undefined)}
				>
					{action}
					<Cost credits={price} what={t.credits.paid.image} />
				</Button>
				<Button variant="secondary" onclick={() => (open = false)}>{t.entry.media.cancel}</Button>
			</div>
		</div>
	</DialogContent>
</Dialog>
