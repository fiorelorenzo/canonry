<script lang="ts">
	/**
	 * The one field (LOR-2256), with the Loremaster at its side: one line that grows to six, and
	 * a button that does the highlighted line, off while there is none. The foot of the page and
	 * the Ask page draw this one.
	 */
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import type { Presence } from '#lib/components/loremaster/face.ts';
	import { MAX_QUESTION_CHARS } from '#lib/bounds.ts';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		value = $bindable(''),
		field = $bindable(null),
		send = $bindable(null),
		presence,
		locale,
		open,
		search,
		sendable,
		credits,
		placeholder,
		label,
		sendLabel,
		onSubmit,
		...restProps
	}: Omit<HTMLTextareaAttributes, 'value' | 'placeholder'> & {
		value?: string;
		field?: HTMLTextAreaElement | null;
		send?: HTMLButtonElement | null;
		/** `null` where he has no part: an account page, the table. */
		presence: Presence | null;
		locale: Locale;
		/** Taller, with the field on its own fill: the conversation stands over it. */
		open: boolean;
		/** Nothing can be asked here: the field finds and goes. */
		search: boolean;
		sendable: boolean;
		credits: number;
		placeholder: string;
		label: string;
		sendLabel: string;
		onSubmit: () => void;
	} = $props();

	const uid = $props.id();
	/** Nothing is said where asking costs the reader nothing, or the field only searches. */
	const priced = $derived(!search && credits > 0);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (sendable) onSubmit();
	}

	function keydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		restProps.onkeydown?.(event);
		// Enter sends; Shift and Enter writes a line, and an input method's Enter is its own.
		if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.isComposing) {
			return;
		}
		event.preventDefault();
		event.currentTarget.form?.requestSubmit();
	}
</script>

<form
	class={[
		'relative flex items-end gap-2 pr-2.5 ease-arrive motion-safe:transition-[min-height,padding] motion-safe:duration-spring',
		presence ? 'pl-26 sm:pl-32' : 'pl-2.5',
		open ? 'min-h-26 py-3' : 'min-h-17 py-2'
	]}
	aria-label={presence ? 'Loremaster' : label}
	onsubmit={submit}
>
	{#if presence}
		<LoremasterFace
			face={presence.face}
			sentence={presence.sentence}
			sentenceId="{uid}-state"
			size={96}
			figureClass="max-sm:h-auto! max-sm:w-21! [&>svg]:size-full"
			class="pointer-events-none absolute bottom-0 left-3 sm:left-6 [&>span:last-child]:sr-only"
		/>
	{/if}
	<div class="relative min-w-0 flex-1 self-end">
		<textarea
			{...restProps}
			bind:this={field}
			bind:value
			rows="1"
			maxlength={MAX_QUESTION_CHARS}
			class={[
				'block field-sizing-content max-h-42 w-full resize-none rounded-3xl px-4.5 py-3 text-title leading-6 text-ink placeholder:text-muted focus-visible:outline-muted',
				open ? 'bg-panel-2' : 'bg-transparent',
				priced && 'pr-16'
			]}
			aria-label={label}
			aria-describedby={presence ? `${uid}-state` : undefined}
			{placeholder}
			enterkeyhint={search ? 'go' : 'send'}
			autocomplete="off"
			onkeydown={keydown}></textarea>
		{#if priced}
			<span class="absolute right-4 bottom-3 text-meta leading-6 text-muted">
				<!-- A short balance is said once there is a question to pay for. -->
				<Cost {credits} what={messages(locale).credits.paid.answer} gate={value.trim() !== ''} />
			</span>
		{/if}
	</div>
	<!-- `aria-disabled`, not `disabled`: it stays where the keyboard can return to. -->
	<button
		bind:this={send}
		type="submit"
		class={[
			'grid size-12.5 shrink-0 place-items-center rounded-full ease-arrive motion-safe:transition-[background-color,scale] motion-safe:duration-change',
			!sendable && 'cursor-default bg-panel-2 text-muted',
			sendable && 'active:scale-90',
			sendable && !search && 'bg-lore-fill text-on-lore-fill',
			sendable && search && 'bg-primary text-primary-foreground'
		]}
		aria-disabled={!sendable}
	>
		<span class="sr-only">{sendLabel}</span>
		<ArrowRightIcon class="size-5.5" aria-hidden="true" />
	</button>
</form>
