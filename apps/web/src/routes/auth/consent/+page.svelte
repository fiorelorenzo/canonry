<script lang="ts">
	/**
	 * The consent page (LOR-1246, rebuilt by LOR-1606): which assistant asks, what it may do,
	 * which worlds it reaches and what it cannot do, in plain words.
	 *
	 * Everything the client says about itself is shown as a claim and never as a fact: the name
	 * is what it calls itself, and the host of its metadata document is the one part of its
	 * identity it could not choose freely. No logo is fetched or shown, so nothing here lets the
	 * client learn that the page was opened.
	 *
	 * Worlds start unticked and need at least one: the GM hands a world over, the page does not
	 * assume it. The scopes start ticked, because they are what the client asked for and the GM
	 * narrows them.
	 *
	 * No `use:enhance`: the answer is a redirect to the client's own address, and a full
	 * navigation is what every kind of callback address works with. See `+page.server.ts`.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ClockAlertIcon from '@lucide/svelte/icons/clock-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import { resolve } from '$app/paths';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).auth.consent);
	const view = $derived(data.view);
	const stale = $derived(!view || !data.oauthQuery);
	const problem = $derived(data.problem ?? 'expired');

	// A refused submit sends the ticks back; a first visit starts every scope ticked and every
	// world unticked.
	const universeTicked = (id: string) => form?.universe?.includes(id) ?? false;
	const scopeTicked = (scope: string) => (form?.scope ? form.scope.includes(scope) : true);
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

{#snippet staleMark()}
	<span class="grid size-13 place-items-center rounded-full bg-warn-bg text-warn">
		<ClockAlertIcon aria-hidden="true" class="size-7" />
	</span>
{/snippet}

{#snippet fieldError(message: string, id?: string)}
	<p {id} role="alert" class="mt-2 flex items-start gap-1.5 text-meta text-danger">
		<CircleAlertIcon aria-hidden="true" class="mt-0.5 size-3.5 flex-none" />
		<span>{message}</span>
	</p>
{/snippet}

<AuthShell
	locale={data.locale}
	title={stale ? (problem === 'expired' ? t.expiredTitle : t.nothingTitle) : t.title}
	mark={stale ? staleMark : undefined}
	side="assistant"
	switcher={false}
>
	{#if !view || !data.oauthQuery}
		<p role="alert" class="text-body text-ink-2">{t.problems[problem]}</p>
	{:else}
		<div class="grid gap-1 rounded-surface bg-panel px-5 py-4">
			<p class="text-body font-semibold break-words text-ink">
				{t.asks(view.client.name ?? view.client.host)}
			</p>
			<p class="text-meta break-words text-ink-2">{t.claim(view.client.host)}</p>
		</div>

		<!-- The request stays in the address: a refused choice loads this page again from it. -->
		<form method="post" action="?/decide&{data.oauthQuery}" class="grid gap-3">
			<input type="hidden" name="oauth_query" value={data.oauthQuery} />

			<fieldset>
				<legend class="mb-1 text-body font-semibold text-ink">{t.scopesLegend}</legend>
				{#each view.request.scopes as scope (scope)}
					<label class="mb-1 flex cursor-pointer items-start gap-3 rounded-lg bg-panel px-4 py-2">
						<input
							type="checkbox"
							name="scope"
							value={scope}
							checked={scopeTicked(scope)}
							aria-invalid={form?.field === 'scope' ? true : undefined}
							aria-describedby={form?.field === 'scope' ? 'scope-error' : undefined}
							class="mt-0.5 size-4 shrink-0"
						/>
						<span class="text-body text-ink">
							{t.scopes[scope].title}
							<span class="block text-meta text-ink-2">{t.scopes[scope].detail}</span>
						</span>
					</label>
				{/each}
				{#if form?.field === 'scope'}
					{@render fieldError(form.error, 'scope-error')}
				{/if}
			</fieldset>

			<fieldset>
				<legend class="mb-1 text-body font-semibold text-ink">{t.universesLegend}</legend>
				{#each view.universes as universe (universe.id)}
					<label
						class="mb-1 flex items-start gap-3 rounded-lg bg-panel px-4 py-2"
						class:cursor-pointer={universe.assistantsAllowed}
					>
						<input
							type="checkbox"
							name="universe"
							value={universe.id}
							disabled={!universe.assistantsAllowed}
							checked={universe.assistantsAllowed && universeTicked(universe.id)}
							aria-invalid={form?.field === 'universe' ? true : undefined}
							aria-describedby={form?.field === 'universe' ? 'universe-error' : undefined}
							class="mt-0.5 size-4 shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
						/>
						<span class="min-w-0 text-body break-words text-ink">
							{universe.name}
							{#if !universe.assistantsAllowed}
								<span class="block text-meta text-ink-2">{t.assistantsOff}</span>
							{/if}
						</span>
					</label>
				{:else}
					<p class="text-body text-ink-2">{t.noUniverses}</p>
				{/each}
				{#if form?.field === 'universe'}
					{@render fieldError(form.error, 'universe-error')}
				{:else if view.universes.length > 0}
					<p class="mt-2 text-meta text-muted">{t.universesHint}</p>
				{/if}
			</fieldset>

			<div>
				<h2 class="mb-1 text-body font-semibold text-ink">{t.cannotHeading}</h2>
				<ul class="grid gap-1">
					{#each t.cannot as line (line)}
						<li class="flex items-start gap-2 text-meta text-ink-2">
							<XIcon aria-hidden="true" class="mt-0.5 size-3.5 flex-none" />
							<span>{line}</span>
						</li>
					{/each}
				</ul>
			</div>

			<p class="text-meta text-ink-2">
				{t.disclosure}
				<InlineLink href={resolve('privacy')}>{t.privacyLink}</InlineLink>
			</p>
			<p class="text-meta text-ink-2">{t.disconnectNote}</p>

			{#if form?.error && !form.field}
				{@render fieldError(form.error)}
			{/if}

			<!-- Kept in sight while the list above is read. Allow is first in the markup, so Enter presses it, and drawn on the right. -->
			<div class="sticky bottom-0 flex flex-row-reverse gap-2.5 bg-paper py-2">
				<Button
					type="submit"
					name="decision"
					value="allow"
					class="h-12 flex-1 rounded-lg text-title"
				>
					{t.allow}
				</Button>
				<Button
					type="submit"
					name="decision"
					value="deny"
					variant="secondary"
					class="h-12 flex-1 rounded-lg text-title"
				>
					{t.deny}
				</Button>
			</div>
			<p class="text-meta text-muted">{t.redirectNote(view.redirectTarget)}</p>
		</form>
	{/if}
</AuthShell>
