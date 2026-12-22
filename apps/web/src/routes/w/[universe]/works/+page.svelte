<script lang="ts">
	/**
	 * Issue #20's index, decision B5 = A. A short list of works, each one a door into its
	 * own tree-plus-editor page; the create form only asks for what the schema requires
	 * to start (`name`, `type`) since a summary, a status and the first act all belong to
	 * the work's own page, not to a wizard here.
	 *
	 * Issue #286 names this field as one of the two the segmented control takes (decision
	 * O4 = B). It is five fixed values rather than the two or three that phrasing leads
	 * with, and it still belongs here rather than in a Select: the five are the whole
	 * answer to "what kind of thing am I starting", short enough to read at once, and
	 * seeing all five is what tells a GM this product has a "novel" at all.
	 *
	 * **Without JavaScript this form keeps working.** The segmented control is a group of
	 * native radios, so `type` posts with no hidden input and no fallback behind it, the
	 * same as the `<select>` it replaces.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let t = $derived(messages(data.locale));
	let creating = $state(false);

	// `t.works.types` is the product's own vocabulary, keyed by the column's enum values,
	// so the segments come from the catalogue rather than being restated here.
	const typeOptions = $derived(
		Object.entries(t.works.types).map(([value, label]) => ({ value, label }))
	);
	let workType = $state('oneshot');
</script>

<svelte:head><title>{t.works.index.title}: {data.current.name}</title></svelte:head>

<Page width="working" title={t.works.index.title} description={t.works.index.description}>
	<div class="px-8 py-10">
		{#if data.works.length === 0}
			<EmptyState kind="cold" message={t.works.index.empty}>
				{#snippet action()}
					<Button href="#work-create-name">{t.works.index.emptyAction}</Button>
				{/snippet}
			</EmptyState>
		{:else}
			<ul class="mt-6 flex flex-col divide-y divide-line">
				{#each data.works as work (work.id)}
					<li class="py-3">
						<a
							href={resolve(`w/${data.current.slug}/works/${work.slug}`)}
							class="font-serif text-title font-medium text-ink hover:underline hover:underline-offset-4"
						>
							{work.name}
						</a>

						<span class="ml-2 text-meta tracking-wide text-muted uppercase">
							{t.works.types[work.type] ?? work.type} · {t.works.statuses[work.status] ??
								work.status}
						</span>
						{#if work.summary}
							<p class="mt-1 max-w-measure text-body text-ink-2">{work.summary}</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<form
			method="POST"
			action="?/create"
			class="mt-8 flex max-w-sm flex-col gap-3 border-t border-line pt-6"
			use:enhance={() => {
				creating = true;
				return async ({ update }) => {
					await update();
					creating = false;
				};
			}}
		>
			<h2 class="text-meta font-semibold tracking-wide text-muted uppercase">
				{t.works.index.createHeading}
			</h2>
			<label class="flex flex-col gap-1 text-body text-ink-2">
				{t.works.index.nameLabel}
				<Input id="work-create-name" name="name" required />
			</label>
			<div class="flex flex-col gap-1 text-body text-ink-2">
				<span id="work-create-type-label">{t.works.index.typeLabel}</span>
				<Segmented
					name="type"
					bind:value={workType}
					options={typeOptions}
					labelledby="work-create-type-label"
					class="w-fit"
				/>
			</div>
			<label class="flex flex-col gap-1 text-body text-ink-2">
				{t.works.index.summaryLabel} <span class="text-muted">{t.works.index.summaryOptional}</span>
				<Textarea name="summary" rows={2} />
			</label>
			{#if form?.message}
				<p class="text-body text-danger">{form.message}</p>
			{/if}
			<Button type="submit" class="mt-1 w-fit" disabled={creating}>
				{creating ? t.works.index.creating : t.works.index.createButton}
			</Button>
		</form>
	</div>
</Page>
