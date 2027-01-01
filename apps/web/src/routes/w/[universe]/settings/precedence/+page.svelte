<script lang="ts">
	/**
	 * Precedence (A2 = A), for a derived world only: each base page an entry here supersedes is
	 * listed struck through. Issue #286, O4 = B: both fields are comboboxes with search, with a
	 * real `<select>` for a browser without JavaScript.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Combobox } from '#lib/components/ui/combobox/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { NativeFallback } from '#lib/components/ui/native-fallback/index.ts';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { postBack, toast } from '#lib/components/ui/toast/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).universe.settings);
	const tControls = $derived(messages(data.locale).controls);

	const entityOptions = $derived(
		data.universeEntities.map((entity) => ({ value: entity.id, label: entity.name }))
	);
	const baseSourceOptions = $derived(
		data.baseDataSources.map((source) => ({ value: source.id, label: source.name }))
	);
	let supersedeEntityId = $state<string | null>(null);
	let supersedeSourceId = $state<string | null>(null);
	const adding = new Save();
	let removing = $state<string | null>(null);

	type Row = PageData['supersedes'][number];
	/** Says a removal happened, and puts it back on Undo. */
	function removed(row: Row) {
		const action = `${resolve(`w/${data.current.slug}/settings/precedence`)}?/addSupersede`;
		toast(t.precedence.removed, () =>
			postBack(action, {
				entityId: row.entityId,
				dataSourceId: row.dataSourceId,
				sourceUrl: row.sourceUrl,
				note: row.note ?? ''
			})
		);
	}
</script>

{#if data.supersedes.length === 0}
	<p class="mt-3 text-body text-muted">{t.precedence.empty}</p>
{:else}
	<ul class="mt-3 flex flex-col gap-3">
		{#each data.supersedes as row (row.id)}
			<li class="flex flex-wrap items-center gap-3 rounded-surface bg-panel p-4 text-body">
				<span class="flex-1 text-ink-2 line-through decoration-line-2">
					{row.dataSourceName} &middot; {row.sourceUrl}
				</span>

				<Badge>
					{t.precedence.supersededBadge}
				</Badge>

				<InlineLink href={resolve(`w/${data.current.slug}/e/${row.entitySlug}`)}>
					{row.entityName}
				</InlineLink>

				<form
					method="POST"
					action="?/removeSupersede"
					use:enhance={() => {
						removing = row.id;
						return async ({ result, update }) => {
							await update();
							removing = null;
							if (result.type === 'success') removed(row);
						};
					}}
				>
					<input type="hidden" name="id" value={row.id} />
					<Button
						type="submit"
						variant="link"
						size="sm"
						class="h-auto p-0 text-meta text-muted hover:text-danger"
						busy={removing === row.id}
					>
						{t.precedence.remove}
					</Button>
				</form>
			</li>
		{/each}
	</ul>
{/if}

<form
	method="POST"
	action="?/addSupersede"
	class="mt-4 flex flex-col gap-3 rounded-surface bg-panel p-5 md:p-6"
	novalidate
	use:enhance={adding.submit}
>
	<h3 class="font-display text-title text-ink">
		{t.precedence.declareHeading}
	</h3>
	<div class="flex flex-col gap-1 text-body text-ink-2">
		<label for="supersede-entity">{t.precedence.entryLabel}</label>
		<div data-js-only>
			<Combobox
				id="supersede-entity"
				bind:value={supersedeEntityId}
				options={entityOptions}
				placeholder={t.precedence.entryPlaceholder}
				searchPlaceholder={tControls.search}
				emptyText={tControls.noMatch}
			/>
		</div>
		<NativeFallback
			name="entityId"
			value={supersedeEntityId}
			options={entityOptions}
			required
			label={t.precedence.entryLabel}
		/>
	</div>
	<div class="flex flex-col gap-1 text-body text-ink-2">
		<label for="supersede-source">{t.precedence.baseSourceLabel}</label>
		<div data-js-only>
			<Combobox
				id="supersede-source"
				bind:value={supersedeSourceId}
				options={baseSourceOptions}
				placeholder={t.precedence.baseSourcePlaceholder}
				searchPlaceholder={tControls.search}
				emptyText={tControls.noMatch}
			/>
		</div>
		<NativeFallback
			name="dataSourceId"
			value={supersedeSourceId}
			options={baseSourceOptions}
			required
			label={t.precedence.baseSourceLabel}
		/>
	</div>
	<label class="flex flex-col gap-1 text-body text-ink-2">
		{t.precedence.sourceUrlLabel}
		<Input name="sourceUrl" type="url" placeholder="https://" required />
	</label>
	<label class="flex flex-col gap-1 text-body text-ink-2">
		<span>{t.precedence.noteLabel} <span class="text-muted">{t.precedence.optional}</span></span>
		<Input name="note" />
	</label>
	<Button type="submit" variant="secondary" class="w-fit" busy={adding.busy}>
		{t.precedence.submit}
	</Button>
	<SaveState save={adding} />
</form>
