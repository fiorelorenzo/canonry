<!--
	LOR-2283: a date picked by thumb, said in the product's language ("giovedì 14 gennaio"),
	whatever language the browser keeps its own date fields in.
-->
<script lang="ts">
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';

	let {
		value = $bindable(),
		locale,
		label,
		onchange
	}: {
		/** `YYYY-MM-DD`, or empty for none. */
		value: string;
		locale: Locale;
		label: string;
		onchange: () => void;
	} = $props();

	const t = $derived(messages(locale).desk.close);
	const DAY = 86_400_000;
	const WEEKS = 6;
	let open = $state(false);

	const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
	const format = (options: Intl.DateTimeFormatOptions) =>
		dateFormat(locale, { ...options, timeZone: 'UTC' });
	const said = (day: string) =>
		format({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(day));

	/** Today on this device, then the weeks from its Monday. */
	const today = $derived.by(() => {
		const now = new Date();
		return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	});
	const days = $derived.by(() => {
		const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
		return Array.from({ length: WEEKS * 7 }, (_, i) => monday + i * DAY);
	});

	function pick(day: string) {
		value = day;
		open = false;
		onchange();
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="secondary"
				class="min-h-12 gap-2"
				aria-label="{label}: {value ? said(value) : t.pickDate}"
			>
				<CalendarIcon aria-hidden="true" class="size-5" />
				{value ? said(value) : t.pickDate}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content align="center" class="w-88 max-w-[calc(100vw-1.5rem)] p-3" data-day-picker>
		<div class="grid grid-cols-7 text-center">
			{#each days.slice(0, 7) as day (day)}
				<span class="pb-1 text-meta text-muted" aria-hidden="true">
					{format({ weekday: 'narrow' }).format(day)}
				</span>
			{/each}
			{#each days as day, i (day)}
				{@const key = iso(day)}
				<button
					type="button"
					class={[
						'flex min-h-11 flex-col items-center justify-center rounded-md text-body tabular-nums',
						value === key
							? 'bg-primary font-semibold text-primary-foreground'
							: 'text-ink hover:bg-control',
						day < today && 'invisible',
						day === today && value !== key && 'font-semibold underline underline-offset-4'
					]}
					aria-label={said(key)}
					data-day={key}
					aria-pressed={value === key}
					onclick={() => pick(key)}
				>
					{#if new Date(day).getUTCDate() === 1 || (day === today && i < 7)}
						<span class="text-meta leading-none">{format({ month: 'short' }).format(day)}</span>
					{/if}
					{new Date(day).getUTCDate()}
				</button>
			{/each}
		</div>
		{#if value}
			<Button type="button" variant="ghost" class="mt-1 min-h-11 w-full" onclick={() => pick('')}>
				{t.noDate}
			</Button>
		{/if}
	</Popover.Content>
</Popover.Root>
