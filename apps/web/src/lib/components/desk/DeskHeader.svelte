<!--
	What the GM reads at rest: where the party is, which session and how long, what sounds, and
	whether anything waits to be sent. Covering the screen is one press; showing it again is held.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import FlagIcon from '@lucide/svelte/icons/flag';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SquareIcon from '@lucide/svelte/icons/square';
	import SunIcon from '@lucide/svelte/icons/sun';
	import VolumeIcon from '@lucide/svelte/icons/volume-2';
	import VolumeXIcon from '@lucide/svelte/icons/volume-x';
	import GlobeIcon from '@lucide/svelte/icons/earth';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import CloudOffIcon from '@lucide/svelte/icons/cloud-off';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import type { WorldIndex } from '#lib/desk/world.ts';
	import type { Waiting } from '#lib/desk/queue.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import Avatar from './Avatar.svelte';
	import HoldButton from './HoldButton.svelte';
	import type { DeskSound } from './sound.svelte.ts';
	import { logLine, type Words } from './words.ts';

	let {
		slug,
		index,
		placeId,
		sessionNumber,
		startedAt,
		worldTime,
		now,
		safe,
		sound,
		soundPrice,
		localSound,
		waiting,
		offline,
		tight,
		theme,
		words,
		locale,
		onplace,
		oncover,
		onplay,
		onhush,
		oncreate,
		ontonight,
		ontheme,
		onclose,
		onretry,
		ondrop,
		recording
	}: {
		/** The recording's strip, which draws nothing when there is nothing to say. */
		recording: Snippet;
		slug: string;
		index: WorldIndex;
		placeId: string | null;
		sessionNumber: number | null;
		startedAt: string | null;
		/** The time in the world, in the GM's words; empty while none was said. */
		worldTime: string;
		now: number;
		safe: boolean;
		sound: DeskSound;
		soundPrice: number;
		localSound: boolean;
		waiting: Waiting[];
		offline: boolean;
		/** The recording's strip has words of its own to say, and room to say them in. */
		tight: boolean;
		theme: 'light' | 'dark';
		words: Words;
		locale: Locale;
		onplace: () => void;
		oncover: (on: boolean) => void;
		onplay: (placeId: string, packId: string) => void;
		onhush: () => void;
		oncreate: () => void;
		ontonight: () => void;
		ontheme: () => void;
		onclose: () => void;
		onretry: () => void;
		ondrop: (id: string) => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk.header);
	const place = $derived(placeId ? index.byId.get(placeId) : undefined);
	const session = $derived(sessionNumber ? m.desk.session(sessionNumber) : '');
	// Nowhere yet: the session is what the screen is.
	const placeName = $derived(
		place
			? safe
				? (place.playersName ?? t.covered)
				: place.name
			: session || m.desk.prepare.nowhere
	);
	const clock = $derived(
		new Date(now).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
	);
	const elapsed = $derived.by(() => {
		if (!startedAt) return '';
		// The time that grows, to the second.
		const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
		const two = (value: number) => String(value).padStart(2, '0');
		return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
	});
	const playing = $derived(sound.placeId ? index.byId.get(sound.placeId) : undefined);
	const playingName = $derived(
		playing && (!safe || playing.players !== 'none')
			? safe
				? playing.playersName
				: playing.name
			: t.sound
	);
	const hereHasSound = $derived(index.world.sounds.some((one) => one.placeId === placeId));
</script>

<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
	<button
		type="button"
		class="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-left"
		onclick={onplace}
	>
		<span class="sr-only">{t.changePlace}:</span>
		{#if place?.coverId && (!safe || place.players !== 'none')}
			<Avatar {slug} entry={place} {safe} class="hidden h-16 w-19 rounded-lg sm:block" />
		{/if}
		<span class="min-w-0">
			<span
				class="line-clamp-2 font-display text-page-title break-words text-ink max-sm:text-head"
				data-place
			>
				{placeName}
			</span>
			<span class="block truncate text-body text-muted tabular-nums">
				{[place ? session : '', clock, elapsed].filter(Boolean).join(' · ')}
			</span>
			<!-- The time in the world, as the GM last said it: their words, so never on a covered
			     screen. -->
			{#if worldTime && !safe}
				<span class="flex items-center gap-1.5 text-body text-ink" data-world-time>
					<ClockIcon aria-hidden="true" class="size-4 shrink-0 text-muted" />
					<span class="truncate first-letter:uppercase">{worldTime}</span>
				</span>
			{/if}
		</span>
	</button>

	<div
		class="flex min-w-0 items-center empty:hidden max-sm:order-last max-sm:basis-full sm:max-w-104 sm:flex-1"
	>
		{@render recording()}
	</div>

	<div class="flex shrink-0 items-center gap-2">
		<!-- Said to a screen reader as it changes; the button below is there only while it does. -->
		<span class="sr-only" role="status">
			{[offline ? t.offline : '', waiting.length ? t.waiting(waiting.length) : '']
				.filter(Boolean)
				.join(' · ')}
		</span>
		{#if offline || waiting.length}
			<Popover.Root>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="secondary" class="min-h-12 gap-2">
							<CloudOffIcon aria-hidden="true" class="size-5" />
							<span class={tight ? 'max-2xl:sr-only' : 'max-sm:sr-only'}>
								{[offline ? t.offline : '', waiting.length ? t.waiting(waiting.length) : '']
									.filter(Boolean)
									.join(' · ')}
							</span>
							{#if waiting.length}
								<span class={tight ? '2xl:hidden' : 'sm:hidden'}>{waiting.length}</span>
							{/if}
						</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content align="end" class="w-80 max-w-[calc(100vw-2rem)]">
					<h2 class="font-display text-title text-ink">{t.queue}</h2>
					<ul class="mt-2 flex max-h-[50dvh] flex-col gap-2 overflow-y-auto">
						{#each waiting as one (one.action.id)}
							<li class="rounded-md bg-panel px-3 py-2">
								<p class="text-body text-ink">{logLine(one.action, words) || m.desk.log.note}</p>
								{#if one.refused}
									<p class="text-meta text-danger">{one.refused}</p>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onclick={() => ondrop(one.action.id)}
									>
										{t.discard}
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
					{#if waiting.length}
						<Button type="button" class="mt-3 min-h-11 w-full" onclick={onretry}>{t.retry}</Button>
					{/if}
				</Popover.Content>
			</Popover.Root>
		{/if}

		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						type="button"
						variant="secondary"
						class={['min-h-12 max-w-56 gap-2', !sound.placeId && 'max-sm:hidden']}
						aria-label="{t.sound}: {sound.placeId ? playingName : t.silent}"
					>
						{#if sound.placeId}
							<VolumeIcon aria-hidden="true" class="size-5" />
						{:else}
							<VolumeXIcon aria-hidden="true" class="size-5 opacity-70" />
						{/if}
						<span class="truncate max-lg:hidden">{sound.placeId ? playingName : t.silent}</span>
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content align="end" class="w-88 max-w-[calc(100vw-2rem)]">
				<h2 class="font-display text-title text-ink">{t.sound}</h2>
				{#if sound.failed}
					<p class="mt-1 text-body text-danger" role="alert">{t.soundFailed}</p>
				{/if}
				{#if sound.placeId}
					<label class="mt-2 flex min-h-11 items-center gap-3 text-body text-ink">
						{t.volume}
						<input
							type="range"
							min="0"
							max="1"
							step="0.01"
							class="h-11 min-w-0 flex-1 accent-primary"
							value={sound.volume}
							oninput={(event) => sound.setVolume(Number(event.currentTarget.value))}
						/>
					</label>
					<ul class="flex flex-col">
						{#each sound.layers as layer, i (layer.id)}
							{@const label = (!safe && layer.name) || m.table.ambientPlayer.layer(i + 1)}
							<li class="flex items-center gap-2">
								<Button
									type="button"
									variant="ghost"
									size="icon"
									aria-pressed={layer.muted}
									aria-label={layer.muted
										? m.table.ambientPlayer.unmuteLayer(label)
										: m.table.ambientPlayer.muteLayer(label)}
									onclick={() => sound.setLayer(layer.id, { muted: !layer.muted })}
								>
									{#if layer.muted}
										<VolumeXIcon aria-hidden="true" />
									{:else}
										<VolumeIcon aria-hidden="true" />
									{/if}
								</Button>
								<span class="min-w-0 flex-1 truncate text-meta text-ink-2">{label}</span>
								<input
									type="range"
									min="0"
									max="1"
									step="0.01"
									class="h-11 w-24 accent-primary"
									aria-label={label}
									value={layer.level}
									oninput={(event) =>
										sound.setLayer(layer.id, { level: Number(event.currentTarget.value) })}
								/>
							</li>
						{/each}
					</ul>
					<Button type="button" class="mt-2 min-h-12 w-full" onclick={onhush}>
						<SquareIcon aria-hidden="true" />
						{t.stop}
					</Button>
				{/if}
				<ul class="mt-3 flex flex-wrap gap-2">
					{#each index.world.sounds.filter((one) => one.placeId !== sound.placeId) as one (one.packId)}
						{@const entry = index.byId.get(one.placeId)}
						{#if entry && (!safe || entry.players !== 'none')}
							<li>
								<Button
									type="button"
									variant="secondary"
									class="min-h-11"
									busy={sound.loading}
									onclick={() => onplay(one.placeId, one.packId)}
								>
									{safe ? entry.playersName : entry.name}
								</Button>
							</li>
						{/if}
					{/each}
				</ul>
				{#if place && !hereHasSound && soundPrice > 0 && !safe}
					<Button
						type="button"
						variant="secondary"
						class="mt-3 min-h-11 w-full whitespace-normal"
						onclick={oncreate}
					>
						{t.createSound(place.name)}
						<Cost credits={soundPrice} upTo what={m.credits.paid.sound} />
					</Button>
				{/if}
				{#if localSound}
					<p class="text-ink-muted mt-3 text-meta">{m.table.ambientPlayer.madeWithAi}</p>
				{/if}
			</Popover.Content>
		</Popover.Root>

		{#if sound.placeId}
			<Button
				type="button"
				variant="secondary"
				size="icon"
				class="size-12"
				aria-label={t.stop}
				title={t.stop}
				onclick={onhush}
			>
				<SquareIcon aria-hidden="true" class="size-5" />
			</Button>
		{/if}

		{#if safe}
			<HoldButton onheld={() => oncover(false)} label={t.uncover} class="min-h-12 px-3.5">
				<EyeOffIcon aria-hidden="true" class="size-5" />
				<span class="max-sm:hidden">{t.covered}</span>
			</HoldButton>
		{:else}
			<Button
				type="button"
				variant="secondary"
				size="icon"
				class="size-12"
				aria-label={t.cover}
				title={t.cover}
				onclick={() => oncover(true)}
			>
				<EyeOffIcon aria-hidden="true" class="size-5" />
			</Button>
		{/if}

		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						type="button"
						variant="secondary"
						size="icon"
						class="size-12"
						aria-label={t.menu}
						title={t.menu}
					>
						<EllipsisIcon aria-hidden="true" class="size-5" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-auto whitespace-nowrap">
				<DropdownMenu.Item class="min-h-11" onSelect={ontonight}>
					<HistoryIcon aria-hidden="true" />{t.tonight}
				</DropdownMenu.Item>
				<DropdownMenu.Item class="min-h-11" onSelect={ontheme}>
					{#if theme === 'dark'}
						<SunIcon aria-hidden="true" />{t.light}
					{:else}
						<MoonIcon aria-hidden="true" />{t.dark}
					{/if}
				</DropdownMenu.Item>
				<DropdownMenu.Item class="min-h-11">
					{#snippet child({ props })}
						<a {...props} href={resolve(`w/${slug}`)}>
							<GlobeIcon aria-hidden="true" />{t.world}
						</a>
					{/snippet}
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item class="min-h-11" onSelect={onclose}>
					<FlagIcon aria-hidden="true" />{t.close}
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</header>
