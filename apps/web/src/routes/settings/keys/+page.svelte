<script lang="ts">
	import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
	import type { OwnKeyCheck } from '@canonry/ai';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import { providerLabel } from '#lib/providers.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Keyed by provider - each provider renders its own toggle/remove/add forms.
	let togglePending = $state<Record<string, boolean>>({});
	let removePending = $state<Record<string, boolean>>({});
	let addPending = $state<Record<string, boolean>>({});
	let testPending = $state<Record<string, boolean>>({});

	let t = $derived(messages(data.locale).settings.keys);

	// Provider names (OpenAI, Anthropic and the rest) are proper nouns and stay out
	// of the catalogue. Shared with #290's keep control and kept-answer history, so the same
	// company is named the same way on every surface that discloses it.

	let keyDateFormat = $derived(
		dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' })
	);

	function keyFor(provider: string) {
		return data.signedIn ? data.keys.find((key) => key.provider === provider) : undefined;
	}

	/** SvelteKit's `ActionData` is a union across every action's fail()/success shape -
	 * `add`'s `{error}` and `toggle`'s `{toggled, active}` do not share a discriminant
	 * TypeScript can narrow on cleanly. This reads a field at runtime instead of leaning
	 * on control-flow narrowing that would otherwise collapse to `never` for a shape the
	 * compiler cannot prove is the one currently present. */
	function fieldOf(candidate: unknown, key: string): unknown {
		return candidate && typeof candidate === 'object' && key in candidate
			? (candidate as Record<string, unknown>)[key]
			: undefined;
	}
</script>

<!-- F3 = C's contextual sentence, in its B home (`docs/design/DECISIONS.md`: "C for
     the sentence itself... every one-liner links to B, the settings panel"). Says plainly
     what turning a key on changes and what it does not (SPEC.md §15, decision F3). -->
<div class="mt-4 max-w-xl rounded-lg border border-line-2 bg-panel-2 p-4 text-body text-ink-2">
	<p class="mt-0">
		{t.infoPara1Before}<strong class="text-ink">{t.infoPara1Bold}</strong>{t.infoPara1After}
	</p>
	<p class="mt-3 mb-0">
		<strong class="text-ink">{t.infoPara2Bold}</strong>{data.ownTextKeys
			? t.infoPara2After
			: t.infoPara2Off}
	</p>
	<p class="mt-2 mb-0">
		<strong class="text-ink">{t.infoPara3Bold}</strong>{data.ownTextKeys
			? t.infoPara3After
			: t.infoPara3Off}
		<InlineLink href={resolve('privacy')}>{t.infoPara3Link}</InlineLink>.
	</p>
</div>

{#if !data.signedIn}
	<p class="mt-6 max-w-measure text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		{t.signInPrompt}
	</p>
{:else}
	<div class="mt-8 flex flex-col gap-4">
		{#each data.providers as provider (provider)}
			{@const key = keyFor(provider)}
			{@const forThisProvider = form && fieldOf(form, 'provider') === provider ? form : null}
			{@const errorHere = forThisProvider
				? (fieldOf(forThisProvider, 'error') as string | undefined)
				: undefined}
			{@const lastFourHere = forThisProvider
				? (fieldOf(forThisProvider, 'lastFour') as string | undefined)
				: undefined}
			{@const checkHere = forThisProvider
				? (fieldOf(forThisProvider, 'check') as OwnKeyCheck | null | undefined)
				: undefined}
			<section class="rounded-lg border border-line bg-panel p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class="font-display text-head text-ink">{providerLabel(provider)}</h2>
					{#if key}
						<Badge
							variant={key.active ? 'ok' : 'secondary'}
							icon={key.active ? undefined : CircleSlashIcon}
						>
							{key.active ? t.activeBadge : t.offBadge}
						</Badge>
					{/if}
				</div>

				{#if key}
					<div class="mt-2 flex flex-wrap items-center gap-2 font-mono text-meta text-ink-2">
						<span
							class="rounded border border-line-2 bg-panel-2 px-2 py-1"
							aria-label={t.keyEndingIn(key.lastFour)}
						>
							&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;{key.lastFour}
						</span>
						<span class="text-muted">
							{t.addedOn(keyDateFormat.format(new Date(key.createdAt)))}
							{#if key.lastUsedAt}
								&middot; {t.lastUsedOn(keyDateFormat.format(new Date(key.lastUsedAt)))}
							{:else}
								&middot; {t.neverUsedYet}
							{/if}
						</span>
					</div>

					{#if key.text && !data.ownTextKeys}
						<p class="mt-2 text-meta text-ink-2">{t.textKeyUnused}</p>
					{:else if key.failedAt}
						<p class="mt-2 text-meta text-danger" data-key-failed>
							{t.failedOn(keyDateFormat.format(new Date(key.failedAt)), key.failedStatus)}
						</p>
					{:else if key.text && data.paused}
						<p class="mt-2 text-meta text-danger" data-key-paused>{t.keysPaused}</p>
					{:else if key.heldUntil}
						<p class="mt-2 text-meta text-danger" data-key-held>
							{t.keyHeld(keyDateFormat.format(new Date(key.heldUntil)))}
						</p>
					{:else if key.text}
						<p class="mt-2 text-meta text-ink-2">
							{key.verifiedAt ? t.keyVerified : t.keyUnverified}
						</p>
					{/if}

					<div class="mt-3 flex flex-wrap gap-2">
						{#if key.text && key.active && data.ownTextKeys}
							<form
								method="POST"
								action="?/test"
								use:enhance={() => {
									testPending = { ...testPending, [provider]: true };
									return async ({ update }) => {
										await update();
										testPending = { ...testPending, [provider]: false };
									};
								}}
							>
								<input type="hidden" name="provider" value={provider} />
								<Button
									type="submit"
									variant="secondary"
									size="sm"
									busy={testPending[provider]}
									busyLabel={t.testing}
								>
									{t.testKey}
								</Button>
							</form>
						{/if}
						<form
							method="POST"
							action="?/toggle"
							use:enhance={() => {
								togglePending = { ...togglePending, [provider]: true };
								return async ({ update }) => {
									await update();
									togglePending = { ...togglePending, [provider]: false };
								};
							}}
						>
							<input type="hidden" name="provider" value={provider} />
							<input type="hidden" name="active" value={key.active ? 'false' : 'true'} />
							<Button
								type="submit"
								variant="secondary"
								size="sm"
								busy={togglePending[provider]}
								busyLabel={key.active ? t.turningOff : t.turningOn}
							>
								{key.active ? t.turnOff : t.turnOn}
							</Button>
						</form>
						<form
							method="POST"
							action="?/remove"
							use:enhance={() => {
								removePending = { ...removePending, [provider]: true };
								return async ({ update }) => {
									await update();
									removePending = { ...removePending, [provider]: false };
								};
							}}
						>
							<input type="hidden" name="provider" value={provider} />
							<Button
								type="submit"
								variant="destructive"
								size="sm"
								busy={removePending[provider]}
								busyLabel={t.forgetting}
							>
								{t.forgetKey}
							</Button>
						</form>
					</div>
				{/if}

				<form
					method="POST"
					action="?/add"
					class="mt-3 flex flex-wrap items-end gap-2"
					use:enhance={() => {
						addPending = { ...addPending, [provider]: true };
						return async ({ update }) => {
							await update();
							addPending = { ...addPending, [provider]: false };
						};
					}}
				>
					<input type="hidden" name="provider" value={provider} />
					<label class="flex flex-1 flex-col gap-1">
						<span class="text-meta text-muted">{key ? t.replaceKeyLabel : t.addKeyLabel}</span>
						<Input
							type="password"
							name="apiKey"
							autocomplete="off"
							placeholder={t.apiKeyPlaceholder(providerLabel(provider))}
						/>
					</label>
					<Button
						type="submit"
						size="sm"
						busy={addPending[provider]}
						busyLabel={key ? t.replacingKey : t.savingKey}
					>
						{key ? t.replaceButton : t.saveButton}
					</Button>
				</form>

				{#if errorHere}
					<p class="mt-2 text-meta text-danger">{errorHere}</p>
				{:else if lastFourHere}
					<p class="mt-2 text-meta text-ok">
						{t.savedConfirmation(lastFourHere)}
					</p>
				{/if}
				{#if checkHere}
					<p class="mt-1 text-meta {checkHere === 'verified' ? 'text-ok' : 'text-danger'}">
						{t.checkResult(checkHere)}
					</p>
				{/if}
			</section>
		{/each}
	</div>
{/if}
