<script lang="ts">
	/**
	 * LOR-1796: nothing on the table screen, or an entry opened from it, takes one tap to a page
	 * that shows secrets. Whatever leads out asks first, Back included: the page the GM prepared
	 * on before Play is one swipe away. Only while an evening runs: once it is closed, or before
	 * one starts, leaving is just leaving (LOR-2253).
	 */
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { leavesTable } from '#lib/table-view.ts';

	let {
		universeSlug,
		evening,
		closing,
		locale
	}: { universeSlug: string; evening: boolean; closing: boolean; locale: Locale } = $props();

	const t = $derived(messages(locale).table.leave);

	/** Where the GM was headed, and how far back when it was Back. */
	let asking = $state<{ url: URL; delta: number | null } | null>(null);
	/** The address the GM just said yes to. */
	let allowed = '';

	beforeNavigate((navigation) => {
		const to = navigation.to?.url;
		if (!to || navigation.willUnload) return;
		if (to.href === allowed) return;
		const table = resolve(`w/${universeSlug}/table`);
		if (!leavesTable(to.pathname, table, evening)) return;
		// LOR-2283: the recap is the next step of a close.
		if (closing && to.pathname.startsWith(table.replace(/table$/, 'recap/'))) return;
		navigation.cancel();
		asking = { url: to, delta: navigation.type === 'popstate' ? navigation.delta : null };
	});

	function leave() {
		if (!asking) return;
		const { url, delta } = asking;
		allowed = url.href;
		asking = null;
		// Back stays Back: the history is not given a new entry.
		if (delta !== null) history.go(delta);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- an address the app linked to
		else void goto(url.href);
	}
</script>

<Dialog bind:open={() => asking !== null, (open) => (asking = open ? asking : null)}>
	<DialogContent closeLabel={t.stay}>
		<DialogHeader>
			<DialogTitle>{t.title}</DialogTitle>
			<DialogDescription>{t.body}</DialogDescription>
		</DialogHeader>
		<DialogFooter>
			<Button type="button" variant="secondary" class="h-11" onclick={leave}>{t.confirm}</Button>
			<Button type="button" class="h-11" onclick={() => (asking = null)}>{t.stay}</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
