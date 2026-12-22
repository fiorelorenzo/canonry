<script lang="ts">
	/** Deleting this world, and only it: what goes, a copy first, then its name typed. */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.settings.deletion);
	const world = $derived(data.current);
	let typed = $state('');
	let deleting = $state(false);

	const goes = $derived([
		t.entries(data.contents.entities),
		t.proposals(data.contents.pendingProposals),
		t.media(data.contents.media),
		t.conversations(data.contents.keptAnswers),
		...(data.contents.revelations > 0 ? [t.players(`/p/${world.slug}`)] : []),
		t.imports
	]);
</script>

<p class="text-body text-ink-2">{t.intro}</p>

{#if !data.isOwner}
	<p class="mt-4 text-body text-ink">{t.ownerOnly}</p>
{:else if data.derived.length > 0}
	<p class="mt-4 text-body text-ink">{t.derived(data.derived.join(', '))}</p>
{:else}
	<div class="mt-4 rounded-lg border-2 border-danger p-4">
		<p class="text-body font-semibold text-ink">{t.goes(world.name)}</p>
		<ul class="mt-2 list-disc pl-5 text-body text-ink-2">
			{#each goes as item (item)}
				<li>{item}</li>
			{/each}
		</ul>
		<p class="mt-4 text-body text-ink-2">
			{t.copyFirst}
			<InlineLink href={resolve(`w/${world.slug}/settings/export`)}>{t.exportLink}</InlineLink>
		</p>
		<form
			method="POST"
			action="?/delete"
			class="mt-4 flex flex-col gap-3"
			use:enhance={() => {
				deleting = true;
				return async ({ update }) => {
					await update({ reset: false });
					deleting = false;
				};
			}}
		>
			<div class="flex flex-col gap-1.5">
				<Label for="confirm-name">{t.confirmLabel(world.name)}</Label>
				<Input
					id="confirm-name"
					name="name"
					autocomplete="off"
					spellcheck="false"
					required
					bind:value={typed}
					class="max-w-sm"
				/>
			</div>
			{#if form?.error}
				<p role="alert" class="text-body text-danger">{form.error}</p>
			{/if}
			<Button
				type="submit"
				variant="destructive"
				class="w-fit"
				disabled={typed.trim() !== world.name}
				busy={deleting}
				busyLabel={t.deleting}
			>
				{t.button(world.name)}
			</Button>
		</form>
	</div>
{/if}
