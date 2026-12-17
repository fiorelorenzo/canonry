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
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { ordinal, canWrite, locale }: { ordinal: number; canWrite: boolean; locale: Locale } =
		$props();
	let t = $derived(messages(locale).entry.sessionOrdinal);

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
		saved = false;
		return async ({ result, update }) => {
			submitting = false;
			if (result.type === 'failure') {
				failure = (result.data as { ordinalError?: string } | undefined)?.ordinalError ?? null;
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
</form>
