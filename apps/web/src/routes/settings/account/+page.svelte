<script lang="ts">
	/**
	 * Issue #143 (I6 = B): profile and sign-in - name, email, public handle, password, sign out
	 * everywhere. Deleting the account is its own section, `../delete`.
	 *
	 * One row per thing, each saying how its own save went; removing the handle happens at once
	 * and a toast puts it back (docs/ux/GRAMMAR.md).
	 *
	 * Name and password are server actions too, since #262. They used to be `onsubmit`
	 * handlers calling `authClient.updateUser`/`authClient.changePassword`, which meant a
	 * submit before hydration was a GET to this URL; they leaked nothing only because those
	 * inputs carried no `name` attribute, and a nameless credential field is not a guard
	 * anybody reading this file would recognise as one. A refusal is said in the catalogue's
	 * words, never the library's.
	 *
	 * Sign out everywhere stays on `authClient`: it is a button, not a form, so it submits
	 * no field and nothing of its own can reach a URL.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { endSession } from '#lib/components/shell/sign-out.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import SettingsRow from '#lib/components/settings/SettingsRow.svelte';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { postBack, toast } from '#lib/components/ui/toast/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).settings.account);

	const name = new Save((data) => data?.nameError);
	const handle = new Save((data) => data?.handleError);
	const password = new Save((data) => data?.passwordError, { reset: true });
	let handleRemoving = $state(false);
	// Save is offered once a field differs from what is kept; `null` is an untouched field.
	let typedName = $state<string | null>(null);
	let typedHandle = $state<string | null>(null);
	const nameChanged = $derived(typedName !== null && typedName !== (data.user?.name ?? ''));
	const handleChanged = $derived(typedHandle !== null && typedHandle !== (data.handle ?? ''));

	/** Says the handle is gone, and takes it back on Undo. */
	function handleRemoved(old: string) {
		const action = `${resolve('settings/account')}?/saveHandle`;
		toast(t.handleRemoved, () => postBack(action, { handle: old }));
	}

	let signingOutEverywhere = $state(false);
	let signOutEverywhereError = $state<string | null>(null);

	async function signOutEverywhere() {
		signOutEverywhereError = null;
		signingOutEverywhere = true;
		// #143: revokeSessions deletes every session row for this account, current one
		// included, but does not itself clear this browser's cookie - the follow-up
		// signOut() is what makes "everywhere" include this device too, immediately,
		// rather than leaving it holding a cookie for a session Better Auth already
		// deleted server-side.
		const { error } = await authClient.revokeSessions();
		if (error) {
			signOutEverywhereError = error.message ?? t.signOutEverywhereFailedFallback;
			signingOutEverywhere = false;
			return;
		}
		// The session is revoked whatever the answer: loading the page again shows it.
		if (!(await endSession(data.user?.id))) location.reload();
	}
</script>

{#if !data.user}
	<p class="mt-6 text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		{t.signInPrompt}
	</p>
{:else}
	<div class="grid gap-3">
		<SettingsRow label={t.nameLabel} save={name}>
			<!-- The server answers an empty field in words, so no browser bubble stands in. -->
			<form
				method="post"
				action="?/saveName"
				class="flex flex-wrap items-center gap-2"
				novalidate
				use:enhance={name.submit}
			>
				<Label for="account-name" class="sr-only">{t.nameLabel}</Label>
				<Input
					id="account-name"
					name="name"
					autocomplete="name"
					required
					value={data.user.name ?? ''}
					oninput={(event) => (typedName = event.currentTarget.value)}
					class="min-w-0 flex-[1_1_16rem]"
				/>
				{#if nameChanged}
					<Button type="submit" variant="secondary" busy={name.busy}>{t.nameSave}</Button>
				{/if}
				<noscript><Button type="submit" variant="secondary">{t.nameSave}</Button></noscript>
			</form>
		</SettingsRow>

		<SettingsRow label={t.emailLabel}>
			<Label for="account-email" class="sr-only">{t.emailLabel}</Label>
			<Input id="account-email" value={data.user.email} readonly disabled />
			<p class="text-meta text-muted">{t.emailNote}</p>
		</SettingsRow>

		<!-- Issue #158: the whole path to a profile existing. The handle is opt-in and chosen
		     here rather than at sign-up (recorded on that issue), so nothing anywhere else asks
		     for one, and an account that never comes to this row has no public page at all.
		     `profileDescription` is guardrail 5's short version beside the control that acts, in
		     the reader's own language, with `/privacy` carrying the same statement in full - F3 =
		     C's pattern, the same one the import and generate surfaces use. -->
		<SettingsRow label={t.profileHeading}>
			<p class="text-body text-ink-2">{t.profileDescription}</p>
			<p class="text-meta text-muted">
				{t.profilePrivacyPrompt}
				<InlineLink href={resolve('privacy')}>{t.profilePrivacyLink}</InlineLink>
			</p>
			<form
				method="post"
				action="?/saveHandle"
				class="flex flex-wrap items-end gap-2"
				novalidate
				use:enhance={handle.submit}
			>
				<div class="flex min-w-0 flex-[1_1_16rem] flex-col gap-1.5">
					<Label for="account-handle">{t.handleLabel}</Label>
					<!-- No `minlength` or `pattern` here on purpose: the rule lives in `@canonry/db`'s
					     `handles.ts`, next to the check constraint that enforces it, and a *value*
					     import from that barrel would pull drizzle and postgres.js into the client
					     bundle - the trap `@canonry/lang`'s own doc comment records from the afternoon
					     the relation catalogue spent in `packages/copilot`. The hint below states the
					     rule in words and the action answers with the exact reason, which is the same
					     division every other control in this pane already uses. -->
					<Input
						id="account-handle"
						name="handle"
						autocomplete="off"
						spellcheck="false"
						required
						value={data.handle ?? ''}
						oninput={(event) => (typedHandle = event.currentTarget.value)}
					/>
				</div>
				{#if handleChanged}
					<Button type="submit" variant="secondary" busy={handle.busy}>{t.handleSave}</Button>
				{/if}
				<noscript><Button type="submit" variant="secondary">{t.handleSave}</Button></noscript>
			</form>
			<SaveState save={handle} help={t.handleHint} />

			{#if data.handle}
				<p class="text-body">
					<span class="text-muted">{t.handleUrlLabel}</span>
					<InlineLink href={`/u/${data.handle}`}>/u/{data.handle}</InlineLink>
				</p>
				<p class="text-meta text-muted">{t.handleChangeNote}</p>
				<form
					method="post"
					action="?/removeHandle"
					use:enhance={() => {
						handleRemoving = true;
						const old = data.handle!;
						return async ({ result, update }) => {
							await update({ reset: false });
							handleRemoving = false;
							if (result.type === 'success') handleRemoved(old);
						};
					}}
				>
					<Button type="submit" variant="secondary" size="sm" busy={handleRemoving}>
						{t.handleRemove}
					</Button>
				</form>
			{:else}
				<p class="text-body text-muted">{t.profileNone}</p>
			{/if}
		</SettingsRow>

		<SettingsRow label={t.passwordHeading} save={password}>
			<form
				method="post"
				action="?/changePassword"
				class="flex max-w-md flex-col gap-3"
				novalidate
				use:enhance={password.submit}
			>
				<div class="flex flex-col gap-1.5">
					<Label for="current-password">{t.currentPasswordLabel}</Label>
					<Input
						id="current-password"
						type="password"
						name="currentPassword"
						autocomplete="current-password"
						required
					/>
				</div>
				<div class="flex flex-col gap-1.5">
					<Label for="new-password">{t.newPasswordLabel}</Label>
					<Input
						id="new-password"
						type="password"
						name="newPassword"
						autocomplete="new-password"
						required
					/>
				</div>
				<Button type="submit" variant="secondary" class="w-fit" busy={password.busy}>
					{t.passwordSave}
				</Button>
			</form>
		</SettingsRow>

		<SettingsRow label={t.sessionsHeading}>
			<p class="text-body text-ink-2">{t.sessionsDescription}</p>
			<Button
				variant="secondary"
				class="w-fit"
				onclick={signOutEverywhere}
				busy={signingOutEverywhere}
				busyLabel={t.signOutEverywhereInProgress}
			>
				{t.signOutEverywhereButton}
			</Button>
			{#if signOutEverywhereError}
				<p role="alert" class="text-body text-danger">{signOutEverywhereError}</p>
			{/if}
		</SettingsRow>
	</div>
{/if}
