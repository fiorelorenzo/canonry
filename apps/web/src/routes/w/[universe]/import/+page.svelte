<script lang="ts">
	/**
	 * A world's own import page: the one import (`ImportIntake`) and the runs that came before,
	 * each leading to its progress, which can be left and come back to (LOR-1598).
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import ImportIntake from '#lib/components/import/ImportIntake.svelte';
	import type { ImportPreview } from '#lib/server/import-flow.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let t = $derived(messages(data.locale).import);

	function formatWhen(value: string | Date): string {
		const date = typeof value === 'string' ? new Date(value) : value;
		return dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
	}
</script>

<svelte:head>
	<title>{tabTitle(t.upload.heading, data.universe.name)}</title>
</svelte:head>

<Page width="reading" eyebrow={data.universe.name} title={t.upload.heading}>
	<div class="flex flex-col gap-8">
		<ImportIntake
			locale={data.locale}
			preview={form && 'stage' in form && form.stage === 'preview' ? (form as ImportPreview) : null}
			error={form && 'error' in form ? (form.error ?? null) : null}
			uploadAccept={data.uploadAccept}
			playbookIds={data.playbookIds}
			playbookLabels={data.playbookLabels}
			fakeDriverSupported={data.fakeDriverSupported}
		/>

		{#if data.jobs.length > 0}
			<div>
				<h2 class="mb-3 font-display text-head text-ink">
					{t.existing.jobsHeading}
				</h2>
				<ul class="flex flex-col gap-2">
					{#each data.jobs as job (job.id)}
						<li>
							<a
								href={resolve(`w/${data.universe.slug}/import/${job.id}`)}
								class="grid min-h-11 gap-0.5 rounded-surface bg-panel px-5 py-3 transition-all hover:bg-frame-2 active:scale-[0.99]"
							>
								<span class="text-body font-semibold text-ink">{formatWhen(job.createdAt)}</span>
								<span class="text-meta text-ink-2">
									{t.job.statusWord[job.status]} &middot; {t.upload.estimate.documentCount(
										job.documentCount
									)} &middot; {t.existing.proposals(job.proposalsEmitted)}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
</Page>
