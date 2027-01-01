<script lang="ts">
	/**
	 * Deleting the account (#154): a server action, since only the server can tell a
	 * confirmation mail that failed to send from one that left. What goes with it is counted.
	 */
	import { enhance } from '$app/forms';
	import { deletionAsked } from '#lib/components/shell/sign-out.ts';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).settings.account);
	let deleteSending = $state(false);
</script>

{#if !data.user}
	<p class="text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		{t.signInPrompt}
	</p>
{:else}
	<div class="rounded-surface bg-panel p-5 md:p-7 [&>*]:max-w-md">
		<p class="text-body text-ink-2">{t.deleteIntro}</p>
		{#if t.deleteImpact(data.deletionImpact)}
			<p class="mt-2 text-body text-ink-2">{t.deleteImpact(data.deletionImpact)}</p>
		{/if}
		{#if data.purchasedCredits > 0}
			<p class="mt-2 text-body font-semibold text-ink">{t.deleteCredits(data.purchasedCredits)}</p>
		{/if}
		{#if data.subscribed}
			<p class="mt-2 text-body text-ink-2">{t.deleteSubscription}</p>
		{/if}
		{#if data.billingFailed}
			<p role="alert" class="mt-3 text-body text-danger">{t.deleteBillingFailed}</p>
		{/if}
		{#if data.worldsInUse}
			<p role="alert" class="mt-3 text-body text-danger">{t.deleteWorldsInUse}</p>
		{/if}
		<p class="mt-3 text-body text-ink-2">
			{t.deleteExportPrompt}
			<InlineLink href={resolve('settings/export')}>{t.deleteExportLink}</InlineLink>
		</p>

		{#if form?.deleteRequested}
			<p class="mt-4 text-body text-ink-2">{t.deleteRequested}</p>
		{:else}
			<form
				method="POST"
				action="?/requestDeletion"
				class="mt-4 flex flex-col gap-3"
				use:enhance={() => {
					deleteSending = true;
					return async ({ result, update }) => {
						if (result.type === 'success' && data.user) deletionAsked(data.user.id);
						await update();
						deleteSending = false;
					};
				}}
			>
				<div class="flex flex-col gap-1.5">
					<Label for="delete-password">{t.deletePasswordLabel}</Label>
					<Input
						id="delete-password"
						type="password"
						name="password"
						autocomplete="current-password"
						required
					/>
				</div>
				<Button
					type="submit"
					variant="destructive"
					busy={deleteSending}
					busyLabel={t.deleteSending}
					class="w-fit"
				>
					{t.deleteButton}
				</Button>
				{#if form?.deleteError}
					<p role="alert" class="text-body text-danger">{form.deleteError}</p>
				{/if}
			</form>
		{/if}
	</div>
{/if}
