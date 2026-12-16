<script lang="ts">
	/**
	 * The consent page (LOR-1246): the smallest page that lets a GM decide what an MCP client
	 * reaches. It sits in the same `AuthShell` as sign-in, so it is the same title page with
	 * one more form, not a second visual language (I2, #139). The design choices it makes
	 * are recorded in `docs/design/DECISIONS.md` as builder's calls, not yet confirmed.
	 *
	 * Everything the client says about itself is shown as a claim and never as a fact: the
	 * name is what it calls itself, and the host of its metadata document is the one part of
	 * its identity it could not choose freely. No logo is fetched or shown, so nothing here
	 * lets the client learn that the page was opened.
	 *
	 * Universes start unticked and need at least one: the GM hands a world over, the page does
	 * not assume it. The scopes start ticked, because they are what the client asked for and the
	 * GM narrows them.
	 *
	 * No `use:enhance`: the answer is a redirect to the client's own address, and a full
	 * navigation is what every kind of callback address works with. See `+page.server.ts`.
	 */
	import { resolve } from '$app/paths';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).auth.consent);
	const view = $derived(data.view);

	// A refused submit sends the ticks back; a first visit starts every scope ticked and
	// every universe unticked.
	const universeTicked = (id: string) => form?.universe?.includes(id) ?? false;
	const scopeTicked = (scope: string) => (form?.scope ? form.scope.includes(scope) : true);
</script>

<svelte:head>
	<title>{t.title}: Canonry</title>
</svelte:head>

<AuthShell locale={data.locale} title={t.title} subtitle={t.subtitle}>
	{#if !view || !data.oauthQuery}
		<p role="alert" class="text-body text-ink-2">
			{data.problem ? t.problems[data.problem] : t.problems.expired}
		</p>
	{:else}
		<form method="post" action="?/decide" class="flex flex-col gap-5">
			<input type="hidden" name="oauth_query" value={data.oauthQuery} />

			<div class="flex flex-col gap-1">
				<p class="font-serif text-title text-ink">{t.asks(view.client.name ?? view.client.host)}</p>
				<p class="text-label text-ink-2">{t.claim(view.client.host)}</p>
			</div>

			<fieldset class="flex flex-col gap-2">
				<legend class="mb-1 text-body font-medium text-ink">{t.scopesLegend}</legend>
				{#each view.request.scopes as scope (scope)}
					<label class="flex items-start gap-2 text-body text-ink-2">
						<input
							type="checkbox"
							name="scope"
							value={scope}
							checked={scopeTicked(scope)}
							class="mt-1 size-4 shrink-0"
						/>
						<span>{t.scopes[scope]}</span>
					</label>
				{/each}
			</fieldset>

			<fieldset class="flex flex-col gap-2">
				<legend class="mb-1 text-body font-medium text-ink">{t.universesLegend}</legend>
				{#each view.universes as universe (universe.id)}
					<label class="flex items-start gap-2 text-body text-ink-2">
						<input
							type="checkbox"
							name="universe"
							value={universe.id}
							checked={universeTicked(universe.id)}
							class="mt-1 size-4 shrink-0"
						/>
						<span>{universe.name}</span>
					</label>
				{:else}
					<p class="text-body text-ink-2">{t.noUniverses}</p>
				{/each}
				{#if view.universes.length > 0}
					<p class="text-label text-ink-2">{t.universesHint}</p>
				{/if}
			</fieldset>

			<p class="text-label text-ink-2">
				{t.disclosure}
				<InlineLink href={resolve('privacy')}>{t.privacyLink}</InlineLink>
			</p>

			{#if form?.error}
				<p role="alert" class="text-body text-danger">{form.error}</p>
			{/if}

			<div class="flex flex-col gap-2">
				<Button type="submit" name="decision" value="allow" class="w-full">{t.allow}</Button>
				<Button type="submit" name="decision" value="deny" variant="secondary" class="w-full">
					{t.deny}
				</Button>
			</div>
			<p class="text-center text-label text-ink-2">{t.redirectNote(view.redirectTarget)}</p>
		</form>
	{/if}
</AuthShell>
