<script lang="ts">
	/**
	 * LOR-1234 (decision B24): when one relationship holds, edited where the GM reads it. A
	 * relationship says from which session the canon says it and until which, both inclusive and
	 * either left open, plus the in-world date as the GM writes it; "no limit" on a side is what
	 * every relationship said before time existed. The sessions offered are the universe's own, in
	 * table order, because an interval names a session and a number nothing has is refused.
	 *
	 * One form carries every claim behind the row (`claimId`, repeated): several sources can say
	 * one edge over one interval, and the GM edits the relationship, not each source. It posts to
	 * `?/setInterval` with `use:enhance`. **It needs scripting to open**: the row's "When" button
	 * is what reveals it, like the app's other dialogs, so there is no no-script path to promise.
	 * `NativeFallback` is here for the other reason it exists, as the value carrier of a `Select`,
	 * which has no `name` of its own. A refusal is said in the GM's language where the form is,
	 * never as an unexplained reload.
	 */
	import { enhance } from '$app/forms';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { NativeFallback } from '#lib/components/ui/native-fallback/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		claimIds,
		validFrom,
		validTo,
		validLabel,
		sessions,
		locale,
		onClose
	}: {
		claimIds: string[];
		validFrom: number | null;
		validTo: number | null;
		validLabel: string | null;
		sessions: { ordinal: number; name: string }[];
		locale: Locale;
		onClose: () => void;
	} = $props();
	let t = $derived(messages(locale).entry.relations);

	// The row's own values seed local state once; the form's result is what changes them after.
	// svelte-ignore state_referenced_locally
	let from = $state(validFrom === null ? 'open' : String(validFrom));
	// svelte-ignore state_referenced_locally
	let until = $state(validTo === null ? 'open' : String(validTo));
	// svelte-ignore state_referenced_locally
	let label = $state(validLabel ?? '');
	let submitting = $state(false);
	let failure = $state<string | null>(null);

	const options = $derived([
		{ value: 'open', label: t.intervalOpenOption },
		...sessions.map((session) => ({
			value: String(session.ordinal),
			label: t.intervalSessionOption(session.ordinal, session.name)
		}))
	] satisfies { value: string; label: string }[]);
	const labelOf = (value: string) =>
		options.find((option) => option.value === value)?.label ?? value;

	const uid = $props.id();
	const fromId = `interval-from-${uid}`;
	const untilId = `interval-until-${uid}`;
	const dateId = `interval-date-${uid}`;
</script>

{#if sessions.length === 0}
	<p class="mt-1.5 text-label text-muted">{t.intervalNoSessions}</p>
{:else}
	<form
		method="POST"
		action="?/setInterval"
		class="mt-2 space-y-2 rounded-md border border-line p-2.5"
		aria-label={t.intervalFormLabel}
		use:enhance={() => {
			submitting = true;
			failure = null;
			return async ({ result, update }) => {
				submitting = false;
				if (result.type === 'failure') {
					failure = (result.data as { intervalError?: string } | undefined)?.intervalError ?? null;
					return;
				}
				await update();
				onClose();
			};
		}}
	>
		{#each claimIds as claimId (claimId)}
			<input type="hidden" name="claimId" value={claimId} />
		{/each}
		<div class="flex flex-wrap items-end gap-3">
			<div class="flex flex-col gap-1">
				<span id={fromId} class="font-mono text-label tracking-wide text-muted uppercase">
					{t.intervalFromLabel}
				</span>
				<div data-js-only>
					<Select.Root type="single" bind:value={from}>
						<Select.Trigger size="sm" aria-labelledby={fromId} disabled={submitting}>
							{labelOf(from)}
						</Select.Trigger>
						<Select.Content>
							{#each options as option (option.value)}
								<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<NativeFallback name="validFrom" value={from} {options} label={t.intervalFromLabel} />
			</div>
			<div class="flex flex-col gap-1">
				<span id={untilId} class="font-mono text-label tracking-wide text-muted uppercase">
					{t.intervalUntilLabel}
				</span>
				<div data-js-only>
					<Select.Root type="single" bind:value={until}>
						<Select.Trigger size="sm" aria-labelledby={untilId} disabled={submitting}>
							{labelOf(until)}
						</Select.Trigger>
						<Select.Content>
							{#each options as option (option.value)}
								<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<NativeFallback name="validTo" value={until} {options} label={t.intervalUntilLabel} />
			</div>
			<div class="flex min-w-40 flex-1 flex-col gap-1">
				<label for={dateId} class="font-mono text-label tracking-wide text-muted uppercase">
					{t.intervalDateLabel}
				</label>
				<Input
					id={dateId}
					name="validLabel"
					bind:value={label}
					maxlength={200}
					disabled={submitting}
				/>
			</div>
		</div>
		<p class="text-label text-muted">{t.intervalDateHint}</p>
		{#if failure}
			<p role="alert" class="text-label text-destructive">{failure}</p>
		{/if}
		<div class="flex gap-2">
			<Button type="submit" size="sm" disabled={submitting}>{t.intervalSave}</Button>
			<Button type="button" size="sm" variant="ghost" onclick={onClose}>{t.intervalCancel}</Button>
		</div>
	</form>
{/if}
