<script lang="ts">
	/**
	 * Sign-in's shape (see that page), with a name and the password's rule said before it can
	 * be broken. `name` is required: `user.name` is `notNull()` in the schema Better Auth owns.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AcceptTerms from '#lib/components/auth/AcceptTerms.svelte';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { focusFirstInvalid } from '#lib/components/auth/first-invalid.ts';
	import { PASSWORD_MIN } from '#lib/components/auth/password.ts';
	import PasswordRule from '#lib/components/auth/PasswordRule.svelte';
	import SocialButtons from '#lib/components/auth/SocialButtons.svelte';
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

	const t = $derived(messages(data.locale).auth.signUp);
	// While an assistant connects, what is made is an account and no world.
	const title = $derived(data.oauthQuery ? t.accountTitle : t.title);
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
	const signInHref = $derived(
		resolve('auth/sign-in') + (data.oauthQuery ? `?${data.oauthQuery}` : '')
	);

	let password = $state('');
	let submitting = $state(false);
</script>

{#snippet signInInstead()}
	<InlineLink href={signInHref}>{t.signInLink}</InlineLink>
{/snippet}

<svelte:head>
	<title>{tabTitle(title)}</title>
</svelte:head>

<AuthShell locale={data.locale} {title}>
	<SocialButtons locale={data.locale} providers={data.providers} />

	<form
		method="post"
		action="?/signUp"
		class="grid gap-3.5"
		novalidate
		use:enhance={({ formElement }) => {
			submitting = true;
			// `reset: false`: a rejected sign-up should not empty the fields just filled in. The
			// password is not among the values the action sends back.
			return async ({ update }) => {
				await update({ reset: false });
				submitting = false;
				await focusFirstInvalid(formElement);
			};
		}}
	>
		{#if data.oauthQuery}
			<input type="hidden" name="oauth_query" value={data.oauthQuery} />
		{/if}
		{#if failure}
			<Notice tone="danger" role="alert">{failure}</Notice>
		{/if}
		<AuthField
			id="name"
			name="name"
			autocomplete="name"
			required
			label={t.nameLabel}
			value={form && 'name' in form ? form.name : ''}
			error={errors.name}
		/>
		<AuthField
			id="email"
			name="email"
			type="email"
			autocomplete="email"
			required
			label={t.emailLabel}
			value={form && 'email' in form ? form.email : ''}
			error={errors.email}
			hint={errors.email === t.emailTaken ? signInInstead : undefined}
		/>
		<AuthField
			id="password"
			name="password"
			type="password"
			autocomplete="new-password"
			required
			minlength={PASSWORD_MIN}
			label={t.passwordLabel}
			bind:value={password}
			error={errors.password}
		>
			{#snippet hint()}
				<!-- A refused password says the rule itself, once. -->
				{#if !errors.password}<PasswordRule locale={data.locale} value={password} />{/if}
			{/snippet}
		</AuthField>

		<Button
			type="submit"
			busy={submitting}
			busyLabel={t.submitting}
			class="h-13 w-full rounded-lg text-title"
		>
			{data.oauthQuery ? t.accountSubmit : t.submit}
		</Button>
	</form>

	<AcceptTerms locale={data.locale} />

	<p class="text-body text-ink-2">
		{t.haveAccount}
		<InlineLink href={signInHref}>{t.signInLink}</InlineLink>
	</p>
</AuthShell>
