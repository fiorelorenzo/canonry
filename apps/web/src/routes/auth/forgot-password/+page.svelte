<script lang="ts">
	/**
	 * `/auth/forgot-password` (#151): ask for a reset link. A server action, since only the
	 * server can tell "no such account" (answered the same as success, on purpose) from a mail
	 * that never left.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import MailCheckIcon from '@lucide/svelte/icons/mail-check';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { focusFirstInvalid } from '#lib/components/auth/first-invalid.ts';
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

	const t = $derived(messages(data.locale).auth.forgotPassword);
	const sent = $derived(page.url.searchParams.has('sent'));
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

{#snippet sentMark()}
	<span class="grid size-13 place-items-center rounded-full bg-ok-bg text-ok">
		<MailCheckIcon aria-hidden="true" class="size-7" />
	</span>
{/snippet}

<AuthShell
	locale={data.locale}
	title={sent ? t.sentTitle : t.title}
	subtitle={sent ? t.success : t.subtitle}
	mark={sent ? sentMark : undefined}
>
	{#if sent}
		<Button
			variant="secondary"
			class="h-13 w-full rounded-lg text-title"
			href={resolve('auth/sign-in')}
		>
			{t.backToSignIn}
		</Button>
		<p class="text-meta text-muted" role="status">
			{t.notArriving}
			<InlineLink href={resolve('auth/forgot-password')}>
				{t.askAgain}
			</InlineLink>.
		</p>
	{:else}
		<form
			method="post"
			action="?/requestReset"
			class="grid gap-3.5"
			novalidate
			use:enhance={({ formElement }) => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
					await focusFirstInvalid(formElement);
				};
			}}
		>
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
			<InlineLink href={resolve('auth/sign-in')}>{t.backToSignIn}</InlineLink>
		</p>
	{/if}
</AuthShell>
