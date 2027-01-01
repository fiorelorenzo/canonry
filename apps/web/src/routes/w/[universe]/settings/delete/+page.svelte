<script lang="ts">
	/** Deleting this world, and only it: what goes, a copy first, then its name typed. */
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.settings.deletion);
	const world = $derived(data.current);
	let typed = $state('');
	let deleting = $state(false);
	// The button waits for the typed name only where a script can watch it being typed: without
	// one it can be pressed, and the server checks the name.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});

	// What this world has, and nothing it has none of.
	const goes = $derived(
		[
			data.contents.entities > 0 && t.entries(data.contents.entities),
			data.contents.pendingProposals > 0 && t.proposals(data.contents.pendingProposals),
			data.contents.media > 0 && t.media(data.contents.media),
			data.rulesPages > 0 && t.rules(data.rulesPages),
			data.contents.keptAnswers > 0 && t.conversations(data.contents.keptAnswers),
			data.contents.revelations > 0 && t.players(`/p/${world.slug}`),
			t.imports
		].filter((line) => typeof line === 'string')
	);
</script>

<p class="text-body text-ink-2">{t.intro}</p>

{#if !data.isOwner}
	<p class="mt-4 rounded-surface bg-panel p-5 text-body text-ink">{t.ownerOnly}</p>
{:else if data.derived.length > 0}
	<p class="mt-4 rounded-surface bg-panel p-5 text-body text-ink">
		{t.derived(data.derived.join(', '))}
	</p>
{:else}
	<div class="mt-4 rounded-surface bg-panel p-6">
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
				const name = world.name;
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'redirect') toast(t.deleted(name));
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
				disabled={mounted && typed.trim().toLocaleLowerCase() !== world.name.toLocaleLowerCase()}
				busy={deleting}
				busyLabel={t.deleting}
			>
				{t.button(world.name)}
			</Button>
		</form>
	</div>
{/if}
