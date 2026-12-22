<script lang="ts">
	/**
	 * A direct link target as well as what the shell's sign-out control points at: signs the
	 * session out the moment this page mounts, then leaves. `onMount` runs once, client-side,
	 * which is the only place `authClient.signOut()` can run.
	 */
	import { onMount } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import Loader from '#lib/components/brand/Loader.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	const locale = $derived(page.data.locale as Locale);
	const t = $derived(messages(locale).auth.signOut);

	onMount(async () => {
		await authClient.signOut();
		await refreshAll();
		await goto(resolve('/'));
	});
</script>

<svelte:head>
	<title>{t.title}: Canonry</title>
</svelte:head>

<AuthShell {locale} title={t.heading} subtitle={t.body} side="none" switcher={false}>
	<div class="justify-self-start" aria-busy="true">
		<Loader label={t.heading} size={48} />
	</div>
</AuthShell>
