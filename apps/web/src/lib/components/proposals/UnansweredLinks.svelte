<script lang="ts">
	/**
	 * LOR-1895: the links nobody has answered for, under the queue. Not urgent, so it carries no
	 * count in the navigation. One answer per link, or one for all an entry shows.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { UnansweredEntry, UnansweredLink } from '#lib/server/unanswered-links.ts';

	let {
		groups,
		universeSlug,
		locale
	}: { groups: UnansweredEntry[]; universeSlug: string; locale: Locale } = $props();

	const t = $derived(messages(locale).entry.mark);
	const labels = $derived(messages(locale).relationTypeLabel);

	let failed = $state<string | null>(null);

	/** The link in words, with its entry as the subject. */
	function words(entry: string, link: UnansweredLink): string {
		if (link.object) {
			const word = relationWord(labels, { ...link, direction: 'from' });
			return `${entry} ${word} ${link.object.name}`;
		}
		if (link.key === 'statement') return link.value ?? '';
		return `${entry}, ${labels(link.key)?.label ?? link.label}: ${link.value}`;
	}
</script>

{#snippet answer(entityId: string, claimIds: string[], name: string, all: boolean)}
	<form
		method="POST"
		action="?/answerLinks"
		class="flex flex-wrap gap-2"
		use:enhance={() => {
			failed = null;
			return async ({ result, update }) => {
				if (result.type === 'success') await update({ reset: false });
				else failed = entityId;
			};
		}}
	>
		<input type="hidden" name="entityId" value={entityId} />
		{#each claimIds as id (id)}
			<input type="hidden" name="claimId" value={id} />
		{/each}
		<Button
			type="submit"
			name="onlyYou"
			value="true"
			variant="secondary"
			class="h-11"
			aria-label={all ? t.keepAllFor(name) : t.keepFor(name)}
		>
			<LockIcon aria-hidden="true" />
			{all ? t.keepAll : t.keep}
		</Button>
		<Button
			type="submit"
			name="onlyYou"
			value="false"
			variant="ghost"
			class="h-11"
			aria-label={all ? t.notSecretAllFor(name) : t.notSecretFor(name)}
		>
			{all ? t.notSecretAll : t.notSecret}
		</Button>
	</form>
{/snippet}

{#if groups.length > 0}
	<section class="mt-10 border-t border-line pt-6" aria-labelledby="unanswered-links-heading">
		<h2 id="unanswered-links-heading" class="font-display text-title text-ink">
			{t.listHeading}
		</h2>
		<p class="mt-1 max-w-measure text-body text-muted">{t.listNote}</p>
		<ul class="mt-4 flex flex-col gap-6">
			{#each groups as group (group.entry.id)}
				<li>
					<h3 class="text-body font-semibold">
						<InlineLink href={resolve(`w/${universeSlug}/e/${group.entry.slug}`)}>
							{group.entry.name}
						</InlineLink>
					</h3>
					<ul class="mt-1 flex flex-col divide-y divide-line">
						{#each group.links as link (link.claimId)}
							{@const said = words(group.entry.name, link)}
							<li class="flex flex-wrap items-center justify-between gap-2 py-2">
								<p class="text-body text-ink-2">{said}</p>
								{@render answer(group.entry.id, [link.claimId], said, false)}
							</li>
						{/each}
					</ul>
					{#if group.links.length > 1}
						<div class="mt-2">
							{@render answer(
								group.entry.id,
								group.links.map((link) => link.claimId),
								group.entry.name,
								true
							)}
						</div>
					{/if}
					{#if failed === group.entry.id}
						<p class="mt-1 text-meta text-danger" role="alert">{t.failed}</p>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
