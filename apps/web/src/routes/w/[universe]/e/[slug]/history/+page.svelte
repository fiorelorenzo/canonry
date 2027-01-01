<script lang="ts">
	/** LOR-1605: the versions of an entry, the changes between two of them, and bringing one back. */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tabTitle } from '#lib/tab-title.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import NativeFallback from '#lib/components/ui/native-fallback/native-fallback.svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import RevisionBadge from '#lib/components/entry/RevisionBadge.svelte';
	import VersionDiff from '#lib/components/entry/VersionDiff.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.entry.history);
	const entryHref = $derived(resolve(`w/${data.universe.slug}/e/${data.entry.slug}`));
	const historyHref = $derived(resolve(`w/${data.universe.slug}/e/${data.entry.slug}/history`));
	const when = (date: Date) =>
		dateFormat(data.locale, { dateStyle: 'long', timeStyle: 'short' }).format(date);

	let restoring = $state(false);
	const restoreSubmit = () => {
		restoring = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			restoring = false;
		};
	};

	/** Who a version is by: the writer, or for accepted text who brought it back or accepted it. */
	const byWhom = (version: PageData['versions'][number]) =>
		version.authorKind === 'human'
			? version.authorName
			: version.authorName
				? t.restoredBy(version.authorName)
				: version.acceptedByName && t.acceptedBy(version.acceptedByName);

	/** The versions picked and not yet asked for, by the field they go in: gone as soon as the
	 * page shows another pair or another entry. */
	let picks = $derived.by<Record<string, string>>(() => {
		void data.compare;
		return {};
	});
	const versionOptions = $derived(
		data.versions.map((version) => ({ value: String(version.n), label: t.version(version.n) }))
	);
</script>

<svelte:head>
	<title>{tabTitle(t.title(data.entry.name), data.universe.name)}</title>
</svelte:head>

<Page width="working" eyebrow={data.universe.name} title={t.title(data.entry.name)}>
	{#snippet actions()}
		<Button variant="ghost" size="sm" href={entryHref}>{t.back}</Button>
	{/snippet}

	<div class="flex flex-col gap-8 pb-6 lg:flex-row-reverse lg:items-start">
		<div class="flex min-w-0 flex-1 flex-col gap-4">
			{#if form && 'restored' in form && form.restored}
				<Notice tone="ok" role="status" id="restore" class="scroll-mt-(--page-band-h)">
					{t.restored(form.restored.version, form.restored.as)}
					<a class="ml-1 underline" href={entryHref}>{t.back}</a>
					<form method="POST" action="?/restore#restore" use:enhance={restoreSubmit} class="mt-2">
						<input type="hidden" name="version" value={form.restored.before} />
						<input type="hidden" name="latest" value={data.latest} />
						<input type="hidden" name="aliases" value="on" />
						<Button type="submit" variant="secondary" size="sm" busy={restoring}>
							{t.undoRestore}
							{#if data.savePrice}
								<Cost
									credits={data.savePrice}
									upTo
									what={messages(data.locale).credits.paid.restore}
								/>
							{/if}
						</Button>
					</form>
				</Notice>
			{:else if form && 'changed' in form}
				<Notice tone="warn" role="alert">{t.changed}</Notice>
			{/if}

			{#if data.restore && !(form && 'restored' in form)}
				{@const restore = data.restore}
				<section
					id="restore"
					aria-labelledby="restore-heading"
					class="flex scroll-mt-(--page-band-h) flex-col gap-3 rounded-surface bg-panel p-5 md:p-7"
				>
					<h2 id="restore-heading" class="font-display text-head text-ink">
						{t.restoreHeading(restore.n)}
					</h2>
					{#if restore.diff.rows.length > 0}
						<VersionDiff diff={restore.diff} locale={data.locale} />
					{:else}
						<p class="text-body text-muted">{t.sameText}</p>
					{/if}
					{#if restore.opensSecret}
						<Notice tone="warn">{t.opensSecret}</Notice>
					{/if}
					<form
						method="POST"
						action="?/restore#restore"
						use:enhance={restoreSubmit}
						class="flex flex-col gap-3"
					>
						<input type="hidden" name="version" value={restore.id} />
						<input type="hidden" name="latest" value={data.latest} />
						{#if restore.aliases}
							{@const now = restore.aliases[0] || t.none}
							{@const then = restore.aliases[1] || t.none}
							{#if restore.diff.rows.length > 0}
								<label class="flex min-h-11 items-center gap-2 text-body text-ink">
									<input type="checkbox" name="aliases" class="size-4 accent-current" />
									{t.restoreNames(now, then)}
								</label>
							{:else}
								<!-- The names are all that differs. -->
								<input type="hidden" name="aliases" value="on" />
								<p class="text-body text-ink">{t.onlyNames(now, then)}</p>
							{/if}
						{/if}
						<p class="text-meta text-muted">{t.restoreNote}</p>
						<div class="flex flex-wrap gap-2">
							<Button type="submit" busy={restoring}>
								{t.restore}
								{#if data.savePrice}
									<Cost
										credits={data.savePrice}
										upTo
										what={messages(data.locale).credits.paid.restore}
									/>
								{/if}
							</Button>
							<Button variant="ghost" href={historyHref}>{t.cancelRestore}</Button>
						</div>
					</form>
				</section>
			{:else if data.compare}
				{@const compare = data.compare}
				<section
					aria-labelledby="compare-heading"
					id="compare"
					class="flex flex-col gap-3 rounded-surface bg-panel p-5 md:p-7"
				>
					<h2 id="compare-heading" class="font-display text-head text-ink">{t.compareHeading}</h2>
					<form method="GET" action="{historyHref}#compare" class="flex flex-wrap items-end gap-3">
						{#each [{ name: 'from', label: t.from, value: compare.from }, { name: 'to', label: t.to, value: compare.to }] as side (side.name)}
							{@const picked = picks[side.name] ?? String(side.value)}
							<div class="flex flex-col gap-1 text-meta text-muted">
								<label for="compare-{side.name}">{side.label}</label>
								<div data-js-only>
									<Select.Root
										type="single"
										bind:value={() => picked, (value) => (picks = { ...picks, [side.name]: value })}
									>
										<Select.Trigger id="compare-{side.name}" class="min-w-32">
											{t.version(Number(picked))}
										</Select.Trigger>
										<Select.Content>
											{#each versionOptions as option (option.value)}
												<Select.Item value={option.value} label={option.label}>
													{option.label}
												</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
								</div>
								<NativeFallback
									name={side.name}
									value={picked}
									options={versionOptions}
									label={side.label}
								/>
							</div>
						{/each}
						<Button type="submit" variant="secondary" class="h-11">{t.compare}</Button>
					</form>
					{#if compare.name}
						<p class="text-body text-ink">{t.renamed(compare.name[0]!, compare.name[1]!)}</p>
					{/if}
					{#if compare.aliases}
						<p class="text-body text-ink">
							{t.otherNames(compare.aliases[0] || t.none, compare.aliases[1] || t.none)}
						</p>
					{/if}
					{#if compare.diff.rows.length > 0}
						<VersionDiff diff={compare.diff} locale={data.locale} />
					{:else}
						<p class="text-body text-muted">{t.identical}</p>
					{/if}
				</section>
			{/if}
		</div>

		<section
			aria-labelledby="versions-heading"
			class="rounded-surface bg-panel p-5 md:p-7 lg:w-96 lg:flex-none"
		>
			<h2 id="versions-heading" class="mb-2 font-display text-head text-ink">
				{t.versionsHeading}
			</h2>
			{#if data.versions.length === 0}
				<EmptyState kind="derived" message={t.empty} explanation={t.explanation} />
			{:else}
				<ol class="flex flex-col divide-y divide-line">
					{#each data.versions as version, index (version.id)}
						<li class="flex flex-col gap-1 py-3">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3 class="text-body font-semibold text-ink">
									{t.version(version.n)}
									{#if index === 0}
										<span class="ml-1 font-normal text-muted">{t.current}</span>
									{/if}
								</h3>
								<RevisionBadge kind={version.authorKind} locale={data.locale} />
							</div>
							<p class="text-meta text-ink-2">
								{[when(version.createdAt), byWhom(version)].filter(Boolean).join(' \u00b7 ')}
							</p>
							{#if version.sameAs !== null}
								<p class="text-meta text-muted">{t.sameAs(version.sameAs)}</p>
							{/if}
							{#if version.opensSecret}
								<p class="text-meta font-medium text-ink">{t.opensSecret}</p>
							{/if}
							{#if version.proposalId}
								<InlineLink
									href={resolve(`w/${data.universe.slug}/review/${version.proposalId}`)}
									class="text-meta"
								>
									{t.proposalLink}
								</InlineLink>
							{/if}
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
								{#if version.n > 1}
									<a
										href="{historyHref}?from={version.n - 1}&to={version.n}#compare"
										class="inline-flex min-h-11 items-center text-meta font-medium text-ink underline underline-offset-4"
										aria-label={t.seeChangesOf(version.n)}
									>
										{t.seeChanges}
									</a>
								{/if}
								{#if !version.isCurrent}
									<Button
										variant="secondary"
										size="sm"
										class="min-h-11"
										href="{historyHref}?restore={version.n}#restore"
										aria-label={t.restoreOf(version.n)}
									>
										{t.restore}
									</Button>
								{/if}
							</div>
						</li>
					{/each}
				</ol>
			{/if}
		</section>
	</div>
</Page>
