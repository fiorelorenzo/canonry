<script lang="ts">
	/**
	 * Who outside Canonry may act on this world (LOR-1250): the switch, the address to give an
	 * assistant, who is connected, each revoked after a confirm, and what any of them can do.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import InfoIcon from '@lucide/svelte/icons/info';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import XIcon from '@lucide/svelte/icons/x';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { ConfirmDialog } from '#lib/components/ui/confirm-dialog/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { dateFormat } from '#lib/i18n/intl.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.settings.assistants);
	const consent = $derived(all.auth.consent);
	const when = $derived(dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }));

	let switchForm = $state<HTMLFormElement>();
	const allowing = new Save();
	let revoking = $state<{ userId: string; clientId: string; name: string }>();
	let confirming = $state(false);
	let copied = $state(false);
	let copyResetTimer: ReturnType<typeof setTimeout> | undefined;

	async function copyAddress() {
		try {
			await navigator.clipboard.writeText(data.address);
		} catch {
			// The address is on screen and selectable by hand.
			return;
		}
		copied = true;
		clearTimeout(copyResetTimer);
		copyResetTimer = setTimeout(() => (copied = false), 2000);
	}
</script>

<div class="flex items-start justify-between gap-4 rounded-surface bg-panel p-5">
	<div>
		<h3 id="assistants-switch" class="font-display text-title text-ink">
			{t.switchLabel(data.current.name)}
		</h3>
		<p id="assistants-state" class="mt-1 max-w-measure text-body text-ink-2">
			{data.allowed ? t.on : t.off}
		</p>
		<SaveState save={allowing} class="mt-1" />
	</div>
	<form method="POST" action="?/setAllowed" bind:this={switchForm} use:enhance={allowing.submit}>
		<input type="hidden" name="allowed" value={(!data.allowed).toString()} />
		<Switch
			bind:checked={() => data.allowed, () => switchForm?.requestSubmit()}
			aria-labelledby="assistants-switch"
			aria-describedby="assistants-state"
		/>
		<noscript>
			<Button type="submit" variant="secondary" size="sm">
				{data.allowed ? t.turnOff : t.turnOn}
			</Button>
		</noscript>
	</form>
</div>

<div class="mt-4 flex items-start gap-3 rounded-lg bg-panel px-4 py-3">
	<InfoIcon aria-hidden="true" class="mt-1 size-4 shrink-0 text-ink-2" />
	<p class="text-body text-ink-2">
		{consent.disclosure}
		<InlineLink href={resolve('privacy')}>{consent.privacyLink}</InlineLink>
	</p>
</div>

<p class="mt-3 text-body">
	<InlineLink href={resolve('docs/assistants')}>{t.guideLink}</InlineLink>
</p>

{#if data.writingStopped}
	<Notice tone="warn" class="mt-4">
		<p>{t.writingStopped}</p>
		<InlineLink href={resolve(`w/${data.current.slug}/settings/loremaster`)}>
			{t.resumeWriting}
		</InlineLink>
	</Notice>
{/if}

{#if data.allowed}
	<section class="mt-6">
		<h3 class="font-display text-title text-ink">{t.addressLabel}</h3>
		<div class="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-panel py-2 pr-2 pl-4">
			<code class="min-w-0 flex-1 font-mono text-meta break-all text-ink">{data.address}</code>
			<Button type="button" variant="secondary" size="sm" onclick={copyAddress}>
				{#if copied}
					<CheckIcon aria-hidden="true" class="size-3.5" />
				{:else}
					<CopyIcon aria-hidden="true" class="size-3.5" />
				{/if}
				<span aria-live="polite">{copied ? t.copied : t.copy}</span>
			</Button>
		</div>
		<p class="mt-2 text-meta text-ink-2">{t.addressHint}</p>
	</section>
{/if}

<section class="mt-8">
	<h3 class="font-display text-title text-ink">{t.connectedHeading}</h3>
	{#if !data.allowed && data.assistants.length > 0}
		<p class="mt-1 max-w-measure text-body text-ink-2">{t.refusedWhileOff}</p>
	{/if}
	{#if data.assistants.length === 0}
		<p class="mt-1 max-w-measure text-body text-ink-2">
			{data.allowed ? t.none : t.noneWhileOff}
		</p>
	{:else}
		<ul class="mt-3 grid gap-3">
			{#each data.assistants as assistant (`${assistant.userId} ${assistant.clientId}`)}
				{@const name = assistant.name ?? assistant.host}
				<li class="rounded-surface bg-panel p-5" data-assistant={assistant.clientId}>
					<div class="flex flex-wrap items-start gap-x-4 gap-y-2">
						<PlugIcon aria-hidden="true" class="mt-1 size-4 shrink-0 text-ink-2" />
						<div class="min-w-0 flex-1 basis-48">
							<p class="text-body font-semibold break-words text-ink">{name}</p>
							<p class="text-meta break-words text-ink-2">{assistant.host}</p>
							<p class="text-meta text-ink-2">
								{t.connectedOn(when.format(assistant.connectedAt))}
							</p>
							<p class="text-meta text-ink-2">
								{assistant.lastCallAt ? t.lastCall(when.format(assistant.lastCallAt)) : t.noCall}
							</p>
							{#if assistant.connectedBy}
								<p class="text-meta text-ink-2">{t.connectedBy(assistant.connectedBy)}</p>
							{/if}
						</div>
						<ul class="flex flex-wrap gap-1.5">
							{#each assistant.scopes as scope (scope)}
								<li><Badge>{t.scopes[scope]}</Badge></li>
							{/each}
						</ul>
					</div>
					<Button
						type="button"
						variant="destructive"
						size="sm"
						class="mt-3 noscript:hidden"
						aria-label={t.revokeNamed(name)}
						onclick={() => {
							revoking = { userId: assistant.userId, clientId: assistant.clientId, name };
							confirming = true;
						}}
					>
						{t.revoke}
					</Button>
					<!-- Without a script the dialog cannot open: the summary asks the question. -->
					<noscript>
						<details class="mt-2">
							<summary
								class="w-fit cursor-pointer list-none rounded-md bg-control px-4 py-2 text-meta font-semibold text-danger [&::-webkit-details-marker]:hidden"
								aria-label={t.revokeNamed(name)}
							>
								{t.revoke}
							</summary>
							<form
								method="POST"
								action="?/revoke"
								class="mt-2 rounded-md bg-danger-bg px-3 py-2.5"
							>
								<input type="hidden" name="userId" value={assistant.userId} />
								<input type="hidden" name="clientId" value={assistant.clientId} />
								<p class="max-w-measure text-body text-ink">
									{t.revokeConfirm(name, data.current.name)}
								</p>
								<Button type="submit" variant="destructive" size="sm" class="mt-2">
									{t.revoke}
								</Button>
							</form>
						</details>
					</noscript>
				</li>
			{/each}
		</ul>
	{/if}
	<p class="mt-3 max-w-measure text-meta text-ink-2">
		{t.records(data.limits.calls, data.limits.proposals)}
	</p>
</section>

{#if revoking}
	<ConfirmDialog
		bind:open={confirming}
		title={t.revokeTitle(revoking.name)}
		body={t.revokeConfirm(revoking.name, data.current.name)}
		confirmLabel={t.revoke}
		action="?/revoke"
		fields={{ userId: revoking.userId, clientId: revoking.clientId }}
	/>
{/if}

<section class="mt-8 grid gap-3 sm:grid-cols-2">
	<div class="rounded-surface bg-panel p-5">
		<h3 class="font-display text-title text-ink">{t.canHeading}</h3>
		<ul class="mt-2 grid gap-1.5">
			{#each t.can as line (line)}
				<li class="flex items-start gap-2 text-body text-ink-2">
					<CheckIcon aria-hidden="true" class="mt-1 size-4 shrink-0" />
					<span>{line}</span>
				</li>
			{/each}
		</ul>
	</div>
	<div class="rounded-surface bg-panel p-5">
		<h3 class="font-display text-title text-ink">{t.cannotHeading}</h3>
		<ul class="mt-2 grid gap-1.5">
			{#each t.cannot as line (line)}
				<li class="flex items-start gap-2 text-body text-ink-2">
					<XIcon aria-hidden="true" class="mt-1 size-4 shrink-0" />
					<span>{line}</span>
				</li>
			{/each}
		</ul>
	</div>
</section>
