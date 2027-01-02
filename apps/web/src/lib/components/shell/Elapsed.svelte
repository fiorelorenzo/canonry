<!-- LOR-2287: how long the session being played has run, ticking. -->
<script lang="ts">
	import { clock } from '#lib/components/recording/recording.svelte.ts';

	let { since, class: className }: { since: string; class?: string } = $props();

	let now = $state(Date.now());
	$effect(() => {
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
</script>

<span class={['tabular-nums', className]}>{clock(now - Date.parse(since))}</span>
