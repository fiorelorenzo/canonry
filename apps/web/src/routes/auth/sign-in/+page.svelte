<script lang="ts">
	/**
	 * Email and password plus whichever social providers `#lib/server/auth.ts` configured
	 * (issue #86), in the account frame (`AuthShell`).
	 *
	 * #262: the session is created by `?/signIn` in `+page.server.ts`, not by a client call.
	 * `method="post"` is what keeps the email and the password out of the query string when the
	 * form is submitted before hydration, and `use:enhance` is the enhancement on top: applying
	 * a `redirect` result is a `goto` that invalidates every load, which is what makes the
	 * shell pick up `locals.user`. `novalidate`, so what is wrong is said by the server beside
	 * the field, in the same words with and without JavaScript.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AcceptTerms from '#lib/components/auth/AcceptTerms.svelte';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { focusFirstInvalid } from '#lib/components/auth/first-invalid.ts';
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

	const t = $derived(messages(data.locale).auth.signIn);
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

	let submitting = $state(false);
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<AuthShell locale={data.locale} title={t.title} failed={!!failure}>
	<SocialButtons locale={data.locale} providers={data.providers} next={data.next} />

	<form
		method="post"
		action="?/signIn"
		class="grid gap-3.5"
		novalidate
		use:enhance={({ formElement }) => {
			submitting = true;
			// `reset: false`: a wrong password should not also empty the email field. The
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
		{#if data.next}
			<input type="hidden" name="next" value={data.next} />
		{/if}
		{#if failure}
			<Notice tone="danger" role="alert">{failure}</Notice>
		{/if}
		<AuthField
			id="email"
			name="email"
			type="email"
			autocomplete="email"
			required
			label={t.emailLabel}
			value={form && 'email' in form ? form.email : ''}
			error={errors.email}
		/>
		<AuthField
			id="password"
			name="password"
			type="password"
			autocomplete="current-password"
			required
			label={t.passwordLabel}
			error={errors.password}
		>
			<!-- After the field, so Tab goes from the address to the password. -->
			{#snippet hint()}
				<InlineLink href={resolve('auth/forgot-password')} class="text-meta">
					{t.forgotPasswordLink}
				</InlineLink>
			{/snippet}
		</AuthField>

		<Button
			type="submit"
			busy={submitting}
			busyLabel={t.submitting}
			class="h-13 w-full rounded-lg text-title"
		>
			{t.submit}
		</Button>
	</form>

	<p class="text-body text-ink-2">
		{t.noAccount}
		<InlineLink href={resolve('auth/sign-up') + (data.oauthQuery ? `?${data.oauthQuery}` : '')}>
			{data.oauthQuery ? t.signUpAccountLink : t.signUpLink}
		</InlineLink>
	</p>
	{#if data.providers.length > 0}
		<!-- A provider's button here opens an account for somebody who has none. -->
		<AcceptTerms locale={data.locale} />
	{/if}
</AuthShell>
