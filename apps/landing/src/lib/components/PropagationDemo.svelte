<script lang="ts">
	/**
	 * The product's gesture, on the home page: change a sentence, see what it touches, decide
	 * each proposal. Accept and Discard are the only things that ever settle one, so there is
	 * no path to a changed canon without that click (guardrail 1). The data is written in
	 * advance (`copy/demo.ts`), nothing calls a model, and the page says so. Without script it
	 * shows its first state: the sentence unchanged and nothing proposed.
	 */
	import { tick } from 'svelte';
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { OUTLINE_BUTTON_SMALL, PRIMARY_BUTTON_SMALL, QUIET_BUTTON_SMALL } from '#lib/button.ts';
	import { DEMO, LINKED, NODES, type NodeKey } from '#lib/copy/demo.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Badge from './Badge.svelte';
	import DemoChart from './DemoChart.svelte';
	import Icon from './Icon.svelte';
	import LineSample from './LineSample.svelte';
	import LoreFace from './LoreFace.svelte';

	let { locale }: { locale: Locale } = $props();
	let t = $derived(DEMO[locale]);

	let variant = $state(0);
	/** Which card is shown: a proposal, or past the last one the rest. */
	let index = $state(0);
	let undone = $state(false);
	let decided = $state<Partial<Record<NodeKey, 'accept' | 'reject'>>>({});

	let current = $derived(t.variants[variant]!);
	let proposal = $derived(current.proposals[index]);
	let decision = $derived(proposal ? decided[proposal.key] : undefined);
	let name = $derived(proposal ? t.names[proposal.key] : '');

	let say = $derived.by(() => {
		if (current.touched.length === 0)
			return { face: 'idle' as const, head: t.idleHead, text: t.idleText };
		if (!proposal) return { face: 'idle' as const, head: t.enoughHead, text: t.enoughText };
		if (decision === 'accept')
			return { face: 'done' as const, head: t.acceptedHead, text: t.acceptedText(name) };
		if (decision === 'reject')
			return { face: 'idle' as const, head: t.rejectedHead, text: t.rejectedText(name) };
		if (undone) return { face: 'waiting' as const, head: t.undoneHead, text: t.undoneText };
		if (index > 0) return { face: 'waiting' as const, head: t.nextHead, text: t.nextText };
		return { face: 'waiting' as const, head: t.touches(current.touched.length), text: t.oneByOne };
	});

	let chartLabel = $derived.by(() => {
		const all = [...new Set([...LINKED, ...current.touched])];
		const proposed = all.filter((key) => current.touched.includes(key) && !decided[key]);
		const linked = all.filter((key) => !proposed.includes(key) && decided[key] !== 'reject');
		const list = (keys: NodeKey[]) => keys.map((key) => t.names[key]).join(', ');
		return t.chartLabel(list(linked), list(proposed));
	});

	// A button that goes away takes the keyboard's place with it, so focus is handed on to
	// the next thing to press.
	let panel: HTMLElement;
	async function focusStep() {
		await tick();
		panel.querySelector<HTMLElement>('[data-next]')?.focus();
	}

	function pick(next: number) {
		variant = next;
		index = 0;
		undone = false;
		decided = {};
	}

	function decide(how: 'accept' | 'reject') {
		decided[proposal!.key] = how;
		undone = false;
		void focusStep();
	}

	function undo() {
		delete decided[proposal!.key];
		undone = true;
		void focusStep();
	}

	function advance() {
		index += 1;
		undone = false;
		void focusStep();
	}

	let choices: HTMLFieldSetElement;
	async function restart() {
		pick(0);
		await tick();
		choices.querySelector<HTMLInputElement>('input')?.focus();
	}
</script>

<div
	class="grid overflow-hidden rounded-lg bg-panel float-edge md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_1fr]"
>
	<div class="grid min-w-0 content-start gap-3.5 p-4 md:p-5">
		<h2 class="text-title font-semibold">{t.chooseHeading}</h2>
		<div class="grid gap-3">
			<div class="flex items-center gap-3">
				<span
					class="grid size-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-selected-strong"
				>
					<Icon name="user" size={18} />
				</span>
				<div>
					<p class="font-serif text-title font-semibold">Aldric Vane</p>
					<p class="text-meta text-ink-2">{t.entryKind}</p>
				</div>
			</div>
			<p class="min-h-36 text-body leading-[1.7] md:min-h-42 xl:min-h-36">
				<span class="highlight-selected transition-colors duration-change">{current.sentence}</span>
				{t.rest}
			</p>
		</div>
		<fieldset bind:this={choices}>
			<legend class="mb-1.5 text-body font-semibold">{t.question}</legend>
			<div class="grid overflow-hidden rounded-md border-[1.5px] border-line">
				{#each t.variants as option, i (i)}
					<label
						class={[
							'flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 font-medium last:border-b-0 has-focus-visible:bg-selected',
							variant === i ? 'bg-selected' : 'hover:bg-panel-2'
						]}
					>
						<input
							type="radio"
							name="demo-variant"
							value={i}
							checked={variant === i}
							onchange={() => pick(i)}
						/>
						<span>{option.label}</span>
					</label>
				{/each}
			</div>
		</fieldset>
	</div>

	<div
		class="grid min-w-0 content-start gap-3.5 border-t border-line p-4 md:border-t-0 md:border-l md:p-5"
	>
		<h2 class="text-title font-semibold">{t.chartHeading}</h2>
		{#key variant}
			<DemoChart names={t.names} touched={current.touched} {decided} label={chartLabel} />
		{/key}
		<p class="flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-meta text-ink-2">
			<span class="inline-flex items-center gap-2"><LineSample kind="canon" />{t.legendCanon}</span>
			<span class="inline-flex items-center gap-2">
				<LineSample kind="proposed" />{t.legendProposed}
			</span>
		</p>
	</div>

	<div
		class="grid min-w-0 content-start gap-3.5 border-t border-line p-4 md:col-span-2 md:p-5 xl:col-span-1 xl:border-t-0 xl:border-l"
		bind:this={panel}
	>
		<h2 class="text-title font-semibold">{t.decideHeading}</h2>
		<div class="flex items-start gap-3" aria-live="polite" data-demo-say>
			<LoreFace state={say.face} />
			<p><b>{say.head}</b> <span class="text-ink-2">{say.text}</span></p>
		</div>

		{#if proposal}
			<div
				class={[
					'grid gap-3 rounded-lg border-[1.5px] bg-panel p-3.5 transition-colors duration-change',
					decision === 'accept'
						? 'border-ink'
						: decision === 'reject'
							? 'border-line-2'
							: 'border-dashed border-lore-line'
				]}
				data-demo-card={proposal.key}
			>
				<div class="flex items-center gap-2.5">
					<span
						class={[
							'grid size-6 shrink-0 place-items-center rounded-full border-[1.5px]',
							decision ? 'border-ink' : 'border-dashed border-lore text-lore'
						]}
					>
						<Icon name={NODES[proposal.key].icon} size={13} />
					</span>
					<b class="min-w-0 grow">{name}</b>
					<span class="text-meta text-ink-2">
						{t.position(index + 1, current.touched.length)}
					</span>
				</div>
				<p class="font-serif text-prose">
					{#each proposal.diff as part, i (i)}
						<!-- What changes is said to a screen reader only while it waits: once decided,
						     it hears the sentence as it now stands. -->
						{#if part.change === 'removed'}
							{#if !decision}<span class="sr-only">&#32;{t.removed}&#32;</span>{/if}<span
								class={decision === 'reject' ? '' : 'text-muted line-through decoration-[1.5px]'}
								aria-hidden={decision === 'accept' ? 'true' : undefined}
							>
								{part.text}
							</span>
						{:else if part.change === 'proposed'}
							{#if decision !== 'reject'}
								{#if !decision}<span class="sr-only">&#32;{t.added}&#32;</span>{/if}<span
									class={decision ? 'underline underline-offset-4' : 'line-proposed'}
								>
									{part.text}
								</span>
							{/if}
						{:else}{part.text}{/if}
					{/each}
				</p>
				<div class="grid gap-0.5 border-l-[3px] border-selected-strong pl-3">
					<q class="font-serif">{current.quote}</q>
					<cite class="text-meta text-muted not-italic">{t.from}</cite>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					{#if decision}
						<Badge
							tone={decision === 'accept' ? 'ok' : 'plain'}
							icon={decision === 'accept' ? 'check' : 'minus'}
							label={decision === 'accept' ? t.accepted : t.rejected}
						/>
						<button type="button" class={PRIMARY_BUTTON_SMALL} onclick={advance} data-next>
							{t.next}
						</button>
						<button type="button" class={QUIET_BUTTON_SMALL} onclick={undo}>{t.undo}</button>
					{:else}
						<button
							type="button"
							class={PRIMARY_BUTTON_SMALL}
							onclick={() => decide('accept')}
							data-next
						>
							{t.accept}
						</button>
						<button type="button" class={OUTLINE_BUTTON_SMALL} onclick={() => decide('reject')}>
							{t.reject}
						</button>
					{/if}
				</div>
			</div>
		{:else if current.touched.length}
			<div class="grid gap-3 rounded-lg border border-line p-3.5">
				<p><b>{t.remaining(current.touched.length - current.proposals.length)}</b></p>
				<p class="text-ink-2">{t.remainingText}</p>
				<div class="flex flex-wrap items-center gap-2">
					<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON_SMALL} data-next>
						{t.signUp}
					</a>
					<button type="button" class={QUIET_BUTTON_SMALL} onclick={restart}>
						<Icon name="rotate-ccw" />{t.restart}
					</button>
				</div>
			</div>
		{/if}
	</div>
</div>
