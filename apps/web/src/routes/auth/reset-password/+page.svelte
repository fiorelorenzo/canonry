<script lang="ts">
	/**
	 * `/auth/reset-password` (#151): where the mail's link lands, `?token=` appended by Better
	 * Auth's own redirect; `?error=INVALID_TOKEN` is that redirect's answer for a link that is
	 * expired or used.
	 *
	 * #262: the reset runs through `?/resetPassword`, so a submit before hydration is a POST.
	 * The token travels twice and both are load-bearing: a hidden field, so the action does not
	 * depend on the query surviving the POST, and on the action URL, so a refused POST without
	 * JavaScript re-renders this form rather than the expired-link state.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import CheckIcon from '@lucide/svelte/icons/check';
	import UnlinkIcon from '@lucide/svelte/icons/link-2-off';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { focusFirstInvalid } from '#lib/components/auth/first-invalid.ts';
	import { PASSWORD_MIN } from '#lib/components/auth/password.ts';
	import PasswordRule from '#lib/components/auth/PasswordRule.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import {
		authMessage,
		type AuthProblem,
		type FieldProblems
	} from '#lib/components/auth/problem.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).auth.resetPassword);
	const token = $derived(page.url.searchParams.get('token'));
	const view = $derived(
		page.url.searchParams.has('done')
			? 'done'
			: (form && 'expired' in form) ||
				  !token ||
				  data.linkExpired ||
				  page.url.searchParams.get('error') === 'INVALID_TOKEN'
				? 'expired'
				: 'form'
	);
	const problems = $derived(
		(form && 'errors' in form ? form.errors : undefined) as FieldProblems | undefined
	);
	const errors = $derived({
		name: authMessage(data.locale, problems?.name),
		email: authMessage(data.locale, problems?.email),
		password: authMessage(data.locale, problems?.password),
		confirmPassword: authMessage(data.locale, problems?.confirmPassword)
	});
	const failure = $derived(
		authMessage(
			data.locale,
			(form && 'error' in form ? form.error : undefined) as AuthProblem | undefined
		)
	);

	let password = $state('');
	let submitting = $state(false);
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

{#snippet stateMark()}
	<span
		class={[
			'grid size-13 place-items-center rounded-full',
			view === 'done' ? 'bg-ok-bg text-ok' : 'bg-danger-bg text-danger'
		]}
	>
		{#if view === 'done'}
			<CheckIcon aria-hidden="true" class="size-7" />
		{:else}
			<UnlinkIcon aria-hidden="true" class="size-7" />
		{/if}
	</span>
{/snippet}

<AuthShell
	locale={data.locale}
	title={view === 'done' ? t.doneTitle : view === 'expired' ? t.expiredTitle : t.title}
	subtitle={view === 'done' ? t.success : view === 'expired' ? t.invalidToken : undefined}
	mark={view === 'form' ? undefined : stateMark}
>
	{#if view === 'done'}
		<Button class="h-13 w-full rounded-lg text-title" href={resolve('auth/sign-in')}>
			{t.signInLink}
		</Button>
	{:else if view === 'expired'}
		<Button class="h-13 w-full rounded-lg text-title" href={resolve('auth/forgot-password')}>
			{t.requestNewLink}
		</Button>
		<p class="text-body text-ink-2">
			<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		</p>
	{:else}
		<form
			method="post"
			action="?/resetPassword&token={token}"
			class="grid gap-3.5"
			novalidate
			use:enhance={({ formElement }) => {
				submitting = true;
				// `reset: false`: a mismatch should not empty both fields. Neither password is
				// among the values the action sends back.
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
					await focusFirstInvalid(formElement);
				};
			}}
		>
			<input type="hidden" name="token" value={token} />
			{#if failure}
				<Notice tone="danger" role="alert">{failure}</Notice>
			{/if}
			<AuthField
				id="new-password"
				name="newPassword"
				type="password"
				autocomplete="new-password"
				required
				minlength={PASSWORD_MIN}
				label={t.newPasswordLabel}
				bind:value={password}
				error={errors.password}
			>
				{#snippet hint()}
					<!-- A refused password says the rule itself, once. -->
					{#if !errors.password}<PasswordRule locale={data.locale} value={password} />{/if}
				{/snippet}
			</AuthField>
			<AuthField
				id="confirm-password"
				name="confirmPassword"
				type="password"
				autocomplete="new-password"
				required
				minlength={PASSWORD_MIN}
				label={t.confirmPasswordLabel}
				error={errors.confirmPassword}
			/>
			<Button
				type="submit"
				busy={submitting}
				busyLabel={t.submitting}
				class="h-13 w-full rounded-lg text-title"
			>
				{t.submit}
			</Button>
		</form>
	{/if}
</AuthShell>
