<script lang="ts">
	/**
	 * LOR-1234 (decision B24): a session's place on the table's timeline, edited where the
	 * session is edited, beside the language control and posting to its own action
	 * (`?/setOrdinal`) so changing it never submits an unsaved body. It is the number a
	 * relation's interval is read against ("until session 5"), unique per universe, and moving
	 * it past a number some relation starts or ends at is refused (B20): the refusal is said
	 * here, in the GM's language, with nothing changed. Only an entry that is a session shows
	 * it. Without scripting it is a plain form field and a button, and works the same.
	 */
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { intervalSummary } from './interval-summary.ts';

	/** One claim a refused move would have changed the meaning of (`ordinalBlockers`). */
	interface Blocker {
		id: string;
		predicate: string;
		/** Read from an entry's text (LOR-1299). */
		read: boolean;
		subject: { slug: string; name: string };
		object: { slug: string; name: string } | null;
		text: string | null;
		validFrom: number | null;
		validTo: number | null;
		validLabel: string | null;
	}

	let {
		ordinal,
		canWrite,
		locale,
		universeSlug
	}: { ordinal: number; canWrite: boolean; locale: Locale; universeSlug: string } = $props();
	let t = $derived(messages(locale).entry.sessionOrdinal);
	let tRelations = $derived(messages(locale).entry.relations);
	let blockers = $state<Blocker[]>([]);
	let blockersTotal = $state(0);

	// svelte-ignore state_referenced_locally
	let value = $state(String(ordinal));
	let submitting = $state(false);
	let failure = $state<string | null>(null);
	let saved = $state(false);
	const uid = $props.id();
	const inputId = `session-ordinal-${uid}`;
</script>

<form
	method="POST"
	action="?/setOrdinal"
	class="flex-none"
	use:enhance={() => {
		submitting = true;
		failure = null;
		blockers = [];
		saved = false;
		return async ({ result, update }) => {
			submitting = false;
			if (result.type === 'failure') {
				const data = result.data as
					| { ordinalError?: string; ordinalBlockers?: Blocker[]; ordinalBlockersTotal?: number }
					| undefined;
				failure = data?.ordinalError ?? null;
				blockers = data?.ordinalBlockers ?? [];
				blockersTotal = data?.ordinalBlockersTotal ?? blockers.length;
				return;
			}
			if (result.type === 'success' && result.data) {
				const data = result.data as { sessionOrdinal: number };
				value = String(data.sessionOrdinal);
				saved = true;
			}
			await update({ reset: false });
		};
	}}
>
	<div class="flex flex-wrap items-center gap-1.5 text-label text-ink-2">
		<label for={inputId} class="font-mono text-label tracking-wide text-muted uppercase">
			{t.label}
		</label>
		<Input
			id={inputId}
			name="ordinal"
			type="number"
			min="1"
			step="1"
			inputmode="numeric"
			bind:value
			disabled={!canWrite || submitting}
			class="h-8 w-20 text-label"
			aria-describedby="{inputId}-hint"
		/>
		<Button type="submit" variant="secondary" size="sm" disabled={!canWrite || submitting}>
			{t.apply}
		</Button>
		{#if saved}
			<span role="status" class="text-label text-muted">{t.saved}</span>
		{/if}
	</div>
	<p id="{inputId}-hint" class="mt-1 text-label text-muted">{t.hint}</p>
	{#if failure}
		<p role="alert" class="mt-1 text-label text-destructive">{failure}</p>
	{/if}
	{#if blockers.length > 0}
		<!-- The claims in the way, each with the entries it joins, so the GM can go and change
		     when they hold (the "When" control of the entry's relations panel). -->
		<ul class="mt-1.5 space-y-1 text-label text-ink-2">
			{#each blockers as blocker (blocker.id)}
				<li>
					<InlineLink href={resolve(`w/${universeSlug}/e/${blocker.subject.slug}`)}>
						{blocker.subject.name}
					</InlineLink>
					<span class="text-muted">{blocker.predicate}</span>
					{#if blocker.object}
						<InlineLink href={resolve(`w/${universeSlug}/e/${blocker.object.slug}`)}>
							{blocker.object.name}
						</InlineLink>
					{:else if blocker.text}
						<span>{blocker.text}</span>
					{/if}
					<span class="text-muted">&middot; {intervalSummary(tRelations, blocker)}</span>
					{#if blocker.read}
						<span class="text-muted" data-read-marker>&middot; {tRelations.readBadge}</span>
					{/if}
				</li>
			{/each}
		</ul>
		{#if blockersTotal > blockers.length}
			<p class="mt-1 text-label text-muted">{t.blockersMore(blockersTotal - blockers.length)}</p>
		{/if}
	{/if}
</form>
