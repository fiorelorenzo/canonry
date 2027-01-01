<script lang="ts">
	/**
	 * LOR-1231, LOR-2267: a GM's own link type, which applies at once. The short form asks how it
	 * reads, both ways; what it holds, how many, between which kinds and its characteristics sit
	 * under "Advanced", with the answers most link types want already given.
	 *
	 * The combinations that contradict themselves are refused in two ways, both from
	 * `validatePredicate`, the same function the server and the accept path run (and the database
	 * is the backstop under all three). A choice that only means something for an entry is
	 * disabled and cleared when the predicate holds a value, so it cannot be ticked into a
	 * contradiction; the rest, which depend on how the choices combine, are named in a list beside
	 * the control that is wrong, as soon as they exist. What is merely unfinished (no kind yet)
	 * is only said once the GM has tried to submit, so the form does not open covered in errors.
	 */
	import { enhance } from '$app/forms';
	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import {
		buildEntityKindIndex,
		LITERAL_CARDINALITIES,
		validatePredicate,
		type PredicateObjectKind,
		type PredicateShape,
		type PredicateValueType,
		type PredicateViolation,
		type RelationCardinality
	} from '@canonry/db/schema';
	import type { Locale, Messages } from '#lib/i18n/index.ts';
	import type { RelationTypeCatalogueRow } from '@canonry/db';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { PREDICATE_FLAGS, PREDICATE_VALUE_TYPES } from '#lib/predicates.ts';
	import { relationTypeDisplayLabel, type CreateActionResult } from './types.js';

	const kinds = getKindCatalogue();

	let {
		t,
		own,
		relationTypeLabel,
		locale,
		form,
		onClose
	}: {
		t: Messages['universe']['relations'];
		/** The universe's own predicates, the only ones a new one can be paired with. */
		own: RelationTypeCatalogueRow[];
		relationTypeLabel: Messages['relationTypeLabel'];
		locale: Locale;
		form?: CreateActionResult | undefined;
		onClose: () => void;
	} = $props();

	const p = $derived(t.predicate);
	const CARDINALITIES: RelationCardinality[] = [
		'one_to_one',
		'one_to_many',
		'many_to_one',
		'many_to_many'
	];

	let open = $state(true);
	$effect(() => {
		if (!open) onClose();
	});

	let label = $state('');
	let inverseLabel = $state('');
	let cardinality = $state<RelationCardinality>('many_to_many');
	let objectKind = $state<PredicateObjectKind>('entity');
	let valueType = $state<PredicateValueType>('text');
	/** The shipped kinds admit every kind under them, so ticking them is "any entry". */
	const roots = kinds()
		.allKeys()
		.filter((key) => kinds().root(key) === key);
	let from = $state<string[]>([...roots]);
	let to = $state<string[]>([...roots]);
	let flags = $state({ symmetric: false, transitive: false, functional: false, temporal: false });
	/** The pair the GM chose, or `none`: the select cannot hold an empty value. */
	let inverseChoice = $state('none');
	let advanced = $state(false);
	let attempted = $state(false);

	const literal = $derived(objectKind === 'literal');
	const cardinalityOptions = $derived(
		literal ? CARDINALITIES.filter((c) => LITERAL_CARDINALITIES.includes(c)) : CARDINALITIES
	);
	/** The universe's own predicates that can still take an inverse. */
	const pairable = $derived(
		own.filter((row) => row.inverseOf === null && row.objectKind === 'entity')
	);
	const inverseTarget = $derived(pairable.find((row) => row.id === inverseChoice));

	const index = $derived(buildEntityKindIndex(kinds().views));
	const shape = $derived<PredicateShape>({
		cardinality,
		objectKind,
		valueType: literal ? valueType : null,
		allowedFrom: from,
		allowedTo: literal ? [] : to,
		symmetric: flags.symmetric,
		transitive: flags.transitive,
		functional: flags.functional,
		temporal: flags.temporal,
		inverse: inverseTarget ? 'other' : flags.symmetric ? 'self' : 'none',
		inversePartner: inverseTarget ?? null
	});
	const violations = $derived(validatePredicate(shape, index));

	/** What is unfinished rather than contradictory: said only once the GM tries to submit. */
	const INCOMPLETE: PredicateViolation[] = ['domainEmpty', 'rangeEmpty', 'literalNeedsValueType'];
	const shown = $derived(violations.filter((v) => attempted || !INCOMPLETE.includes(v)));
	const kindViolations = $derived(
		shown.filter((v) => ['domainEmpty', 'rangeEmpty', 'unknownKind', 'literalHasRange'].includes(v))
	);
	const traitViolations = $derived(shown.filter((v) => !kindViolations.includes(v)));

	// A refusal about something under "Advanced" opens it.
	$effect(() => {
		if (shown.length > 0) advanced = true;
	});

	function chooseObject(next: PredicateObjectKind): void {
		objectKind = next;
		if (next === 'literal') {
			// What only means something between two entries is cleared, not merely hidden, so it
			// is not submitted.
			to = [];
			flags = { ...flags, symmetric: false, transitive: false };
			inverseChoice = 'none';
			if (!LITERAL_CARDINALITIES.includes(cardinality)) cardinality = 'many_to_one';
		}
	}

	function setSymmetric(on: boolean): void {
		flags = { ...flags, symmetric: on };
		// A symmetric predicate is its own inverse and is worded the same both ways.
		if (on) inverseChoice = 'none';
	}

	function toggle(list: string[], key: string, on: boolean): string[] {
		return on ? [...list, key] : list.filter((k) => k !== key);
	}

	const errorMessage = $derived(form?.error);
</script>

<Dialog bind:open>
	<DialogContent closeLabel={t.close}>
		<DialogHeader>
			<DialogTitle>{p.dialogTitle}</DialogTitle>
			<DialogDescription>{p.dialogDescription}</DialogDescription>
		</DialogHeader>
		<form
			method="POST"
			action="?/createRelationType"
			class="flex flex-col gap-4"
			novalidate
			use:enhance={({ cancel }) => {
				attempted = true;
				if (violations.length > 0 || label.trim() === '') cancel();
				return async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') {
						toast(p.done(label.trim()));
						open = false;
					}
				};
			}}
		>
			<!-- Only the fields scroll: the refusal and the submit stay in view, since a long form
			     whose button is below the fold hides the one thing that says why it did not send. -->
			<div class="flex max-h-[62vh] flex-col gap-4 overflow-y-auto p-1">
				<div class="flex flex-col gap-1.5">
					<Label for="predicate-label">{p.labelField}</Label>
					<Input
						id="predicate-label"
						name="label"
						required
						placeholder={p.labelPlaceholder}
						bind:value={label}
						aria-invalid={attempted && label.trim() === ''}
					/>
					{#if attempted && label.trim() === ''}
						<p class="text-meta text-danger">{p.labelRequiredError}</p>
					{/if}
				</div>

				<div class="flex flex-col gap-1.5">
					<Label for="predicate-inverse-label">{p.inverseLabelField}</Label>
					<Input
						id="predicate-inverse-label"
						name="inverseLabel"
						required={!flags.symmetric && !literal}
						disabled={flags.symmetric || literal}
						placeholder={p.inverseLabelPlaceholder}
						value={flags.symmetric ? label : inverseLabel}
						oninput={(event) => (inverseLabel = event.currentTarget.value)}
						aria-describedby={flags.symmetric ? 'predicate-inverse-same' : undefined}
					/>
					{#if flags.symmetric}
						<p id="predicate-inverse-same" class="text-meta text-muted">
							{p.inverseLabelSameHint}
						</p>
					{/if}
				</div>

				<details bind:open={advanced}>
					<summary class="cursor-pointer py-1 text-body font-medium text-ink">{p.advanced}</summary>
					<div class="mt-3 flex flex-col gap-4">
						<fieldset class="flex min-w-0 flex-col gap-2">
							<legend class="text-body font-medium text-ink">{p.objectHeading}</legend>
							<div class="flex flex-wrap gap-4">
								<label class="flex items-center gap-1.5 text-body text-ink-2">
									<input
										type="radio"
										name="objectKind"
										value="entity"
										checked={!literal}
										onchange={() => chooseObject('entity')}
										class="size-4"
									/>
									{p.objectEntity}
								</label>
								<label class="flex items-center gap-1.5 text-body text-ink-2">
									<input
										type="radio"
										name="objectKind"
										value="literal"
										checked={literal}
										onchange={() => chooseObject('literal')}
										class="size-4"
									/>
									{p.objectLiteral}
								</label>
							</div>
							{#if literal}
								<div class="flex flex-col gap-1.5">
									<label class="text-body font-medium text-ink" for="predicate-value-type">
										{p.valueTypeField}
									</label>
									<Select.Root type="single" name="valueType" bind:value={valueType}>
										<Select.Trigger id="predicate-value-type" class="w-full">
											{p.valueType[valueType]}
										</Select.Trigger>
										<Select.Content>
											{#each PREDICATE_VALUE_TYPES as vt (vt)}
												<Select.Item value={vt} label={p.valueType[vt]}>
													{p.valueType[vt]}
												</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
								</div>
							{/if}
						</fieldset>

						<div class="flex flex-col gap-1.5">
							<label class="text-body font-medium text-ink" for="predicate-cardinality">
								{p.cardinalityField}
							</label>
							<Select.Root type="single" name="cardinality" bind:value={cardinality}>
								<Select.Trigger id="predicate-cardinality" class="w-full">
									{t.cardinalityLabel(cardinality)}
								</Select.Trigger>
								<Select.Content>
									{#each cardinalityOptions as option (option)}
										<Select.Item value={option} label={t.cardinalityLabel(option)}>
											{t.cardinalityLabel(option)}
										</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>

						<fieldset class="flex min-w-0 flex-col gap-2" aria-describedby="predicate-domain-hint">
							<legend class="text-body font-medium text-ink">{p.domainHeading}</legend>
							<p id="predicate-domain-hint" class="text-meta text-muted">{p.domainHint}</p>
							<div class="flex flex-wrap gap-3">
								{#each kinds().allKeys() as key (key)}
									<label class="flex items-center gap-1.5 text-body text-ink-2">
										<input
											type="checkbox"
											name="allowedFrom"
											value={key}
											checked={from.includes(key)}
											onchange={(event) => (from = toggle(from, key, event.currentTarget.checked))}
											class="size-4"
										/>
										{kinds().labelWithParent(key, t.entityTypeLabel)}
									</label>
								{/each}
							</div>
						</fieldset>

						<fieldset
							class="flex min-w-0 flex-col gap-2"
							aria-describedby="predicate-range-hint"
							disabled={literal}
						>
							<legend class="text-body font-medium text-ink">{p.rangeHeading}</legend>
							<p id="predicate-range-hint" class="text-meta text-muted">
								{literal ? p.rangeLiteralNone : p.rangeHint}
							</p>
							{#if !literal}
								<div class="flex flex-wrap gap-3">
									{#each kinds().allKeys() as key (key)}
										<label class="flex items-center gap-1.5 text-body text-ink-2">
											<input
												type="checkbox"
												name="allowedTo"
												value={key}
												checked={to.includes(key)}
												onchange={(event) => (to = toggle(to, key, event.currentTarget.checked))}
												class="size-4"
											/>
											{kinds().labelWithParent(key, t.entityTypeLabel)}
										</label>
									{/each}
								</div>
							{/if}
						</fieldset>
						{#if kindViolations.length > 0}
							<ul class="flex flex-col gap-1 text-meta text-danger" role="alert">
								{#each kindViolations as violation (violation)}
									<li>{p.violation[violation]}</li>
								{/each}
							</ul>
						{/if}

						<fieldset class="flex min-w-0 flex-col gap-2">
							<legend class="text-body font-medium text-ink">{p.traitsHeading}</legend>
							{#each PREDICATE_FLAGS as flag (flag)}
								{@const disabled = literal && (flag === 'symmetric' || flag === 'transitive')}
								<label
									class="flex flex-col gap-0.5 text-body text-ink-2"
									class:opacity-60={disabled}
								>
									<span class="flex items-center gap-1.5">
										<input
											type="checkbox"
											name={flag}
											checked={flags[flag]}
											{disabled}
											onchange={(event) =>
												flag === 'symmetric'
													? setSymmetric(event.currentTarget.checked)
													: (flags = { ...flags, [flag]: event.currentTarget.checked })}
											class="size-4"
										/>
										{p.flag[flag].label}
									</span>
									<span class="pl-5.5 text-meta text-muted">{p.flag[flag].hint}</span>
								</label>
							{/each}
						</fieldset>

						<div class="flex min-w-0 flex-col gap-1.5">
							<label class="text-body font-medium text-ink" for="predicate-inverse">
								{p.inverseField}
							</label>
							<Select.Root type="single" name="inverseOfTypeId" bind:value={inverseChoice}>
								<Select.Trigger
									id="predicate-inverse"
									class="w-full min-w-0 [&>span]:min-w-0 [&>span]:truncate"
									disabled={literal || flags.symmetric}
								>
									{#if inverseTarget}
										{relationTypeDisplayLabel(inverseTarget, relationTypeLabel, locale)}
									{:else if flags.symmetric}
										{p.inverseSymmetricNote}
									{:else}
										<span class="text-muted-foreground">{p.inverseNone}</span>
									{/if}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="none" label={p.inverseNone}>{p.inverseNone}</Select.Item>
									{#each pairable as row (row.id)}
										{@const rowLabel = relationTypeDisplayLabel(row, relationTypeLabel, locale)}
										<Select.Item value={row.id} label={rowLabel}>{rowLabel}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						{#if traitViolations.length > 0}
							<ul class="flex flex-col gap-1 text-meta text-danger" role="alert">
								{#each traitViolations as violation (violation)}
									<li>{p.violation[violation]}</li>
								{/each}
							</ul>
						{/if}
					</div>
				</details>
			</div>

			{#if errorMessage}
				<p class="text-body text-danger" role="alert">{errorMessage}</p>
			{/if}

			<DialogFooter>
				<Button type="submit">{p.submit}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
