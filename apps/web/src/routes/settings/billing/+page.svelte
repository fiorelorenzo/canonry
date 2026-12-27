<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { dateFormat, messages, numberFormat } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Keyed by plan id - more than one non-free plan can render its own checkout form.
	let redirecting = $state<Record<string, boolean>>({});

	const t = $derived(messages(data.locale).settings.billing);
	// SPEC.md §17's own example lives on this page: Italian wants a decimal comma and a
	// different digit grouping, not just translated labels around the same digits.
	const eurFormat = $derived(numberFormat(data.locale, { style: 'currency', currency: 'EUR' }));
	const periodFormat = $derived(dateFormat(data.locale, { dateStyle: 'medium' }));
	const quotaT = $derived(messages(data.locale).shell.quota);

	// RD7: the two meters live here; the shell only warns when one is nearly spent. A plan this
	// deployment stopped selling has no granted figure, so its remaining balance is the total.
	const meters = $derived(
		data.signedIn
			? [
					{
						label: quotaT.includedHeading,
						note: quotaT.includedPopoverBody,
						remaining: data.balance.subscriptionCredits,
						total: data.plan?.subscriptionCreditsPerPeriod ?? data.balance.subscriptionCredits
					},
					{
						label: quotaT.warmHeading,
						note: quotaT.warmPopoverBody,
						remaining: data.balance.warmBudgetRemaining,
						total: data.balance.warmBudgetCredits
					},
					...(data.balance.freeImportPages > 0
						? [
								{
									label: t.freeImports.heading,
									note: t.freeImports.note(data.freeImportPages),
									remaining: data.balance.freeImportPages,
									total: data.freeImportPages
								}
							]
						: [])
				]
			: []
	);
</script>

{#if !data.signedIn}
	<p class="mt-6 text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		{t.signInPrompt}
	</p>
{:else}
	{#if data.checkout === 'cancelled'}
		<p class="mt-4 rounded-md border border-line-2 bg-panel-2 px-3 py-2 text-body text-ink-2">
			{t.checkoutCancelled}
		</p>
	{/if}

	<section class="mt-6 rounded-lg border border-line bg-panel p-4">
		<h2 class="font-display text-head text-ink">
			{t.currentPlan(data.plan?.name ?? data.balance.plan)}
		</h2>
		<p class="mt-1 text-body text-ink-2">
			{#if data.balance.plan === 'free'}
				{t.freeRenews}
			{:else if data.balance.periodEnd}
				{t.renews(periodFormat.format(new Date(data.balance.periodEnd)))}
			{:else}
				{t.noRenewalDate}
			{/if}
		</p>

		<dl class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
			{#each meters as meter (meter.label)}
				<div>
					<dt class="text-meta text-muted">{meter.label}</dt>
					<dd class="m-0">
						<span class="font-sans text-head text-ink tabular-nums">
							{quotaT.ratio(meter.remaining, meter.total)}
						</span>
						<div
							class="my-1 h-1.5 overflow-hidden rounded-full bg-line"
							role="progressbar"
							aria-label={meter.label}
							aria-valuemin={0}
							aria-valuemax={meter.total}
							aria-valuenow={Math.max(0, Math.min(meter.remaining, meter.total))}
						>
							<div
								class="h-full rounded-full bg-ink"
								style:width="{meter.total > 0
									? Math.min(100, Math.max(0, (meter.remaining / meter.total) * 100))
									: 0}%"
							></div>
						</div>
						<span class="block text-meta text-ink-2">{meter.note}</span>
					</dd>
				</div>
			{/each}
			<div>
				<dt class="text-meta text-muted">{t.purchased}</dt>
				<dd class="m-0 font-sans text-head text-ink tabular-nums">
					{t.creditsCount(data.balance.purchasedCredits)}
				</dd>
			</div>
		</dl>
		<p class="mt-4 text-meta text-ink-2">
			{data.ownTextKeys ? t.ownKeyNote : t.ownKeyNoteOff}
			<InlineLink href={resolve('settings/keys')}>{t.ownKeyLink}</InlineLink>
		</p>
	</section>

	<section class="mt-8" aria-labelledby="preparation-heading">
		<h2 id="preparation-heading" class="font-display text-head text-ink">
			{t.preparation.heading}
		</h2>
		<p class="mt-1 max-w-measure text-body text-ink-2">{t.preparation.body}</p>
		<form
			method="POST"
			action="?/preparation"
			use:enhance
			class="mt-3 flex flex-wrap items-center gap-3"
		>
			<input type="hidden" name="enabled" value={String(!data.balance.prepareEnabled)} />
			<p class="text-body text-ink">
				{data.balance.prepareEnabled ? t.preparation.on : t.preparation.off}
			</p>
			<Button type="submit" variant="secondary" class="h-11">
				{data.balance.prepareEnabled ? t.preparation.turnOff : t.preparation.turnOn}
			</Button>
		</form>
		<h3 class="mt-4 text-body font-semibold text-ink">{t.preparation.spentHeading}</h3>
		{#if data.preparationSpend.length === 0}
			<p class="mt-1 text-body text-muted">{t.preparation.nothingSpent}</p>
		{:else}
			<ul class="mt-1 max-w-measure">
				{#each data.preparationSpend as world, index (index)}
					<li class="flex justify-between gap-4 border-b border-line py-2 text-body text-ink-2">
						<span class="min-w-0 break-words">
							{world.universeName ?? t.preparation.deletedWorld}
						</span>
						<span class="flex-none tabular-nums">{t.preparation.credits(world.credits)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="mt-8">
		<h2 class="font-display text-head text-ink">{t.plansHeading}</h2>
		<div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
			{#each data.plans as plan (plan.id)}
				{@const current = plan.id === data.balance.plan}
				<div
					class="flex flex-col rounded-lg border p-4"
					class:border-ink={current}
					class:border-line={!current}
					class:bg-selected={current}
					class:bg-panel={!current}
				>
					<h3 class="text-body font-semibold text-ink">{plan.name}</h3>
					<p class="mt-1 font-sans text-head text-ink">
						{eurFormat.format(plan.priceEurPerMonth)}<span class="text-body font-normal text-ink-2">
							{t.perMonth}
						</span>
					</p>
					<p class="mt-2 flex-1 text-meta text-ink-2">
						{t.planCeiling(
							plan.id === 'free',
							plan.subscriptionCreditsPerPeriod,
							plan.warmBudgetCreditsPerPeriod
						)}
					</p>

					{#if current}
						<span class="mt-4 text-meta font-medium text-ink-2">{t.currentPlanBadge}</span>
					{:else if plan.id !== 'free' && data.onSale}
						<form
							method="POST"
							action="?/checkout"
							class="mt-4"
							use:enhance={() => {
								redirecting = { ...redirecting, [plan.id]: true };
								return async ({ result, update }) => {
									if (result.type !== 'redirect')
										redirecting = { ...redirecting, [plan.id]: false };
									await update();
								};
							}}
						>
							<input type="hidden" name="planId" value={plan.id} />
							<Button
								type="submit"
								class="w-full"
								busy={redirecting[plan.id]}
								busyLabel={t.redirecting}
							>
								{t.switchTo(plan.name)}
							</Button>
						</form>
					{/if}
				</div>
			{/each}
		</div>

		{#if !data.onSale}
			<p class="mt-3 text-body text-ink-2">{t.notOnSale}</p>
		{/if}
		{#if form?.error}
			<p class="mt-3 text-body text-danger">{form.error}</p>
		{/if}
	</section>
{/if}
