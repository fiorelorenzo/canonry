<script lang="ts">
	/**
	 * The loader (RD4, RD6): the mark completing itself beside a sentence saying what is being
	 * waited for. Only for a wait on content; a pending button keeps its width and draws the
	 * small mark itself.
	 */
	import Mark from './Mark.svelte';

	let {
		label,
		size = 36,
		class: className = ''
	}: { label: string; size?: number; class?: string } = $props();
</script>

<div class="flex items-center gap-3 text-ink {className}" role="status">
	<Mark {size} live />
	<span class="text-body text-ink-2">{label}</span>
</div>
