<script lang="ts">
	/**
	 * The sign for credits (LOR-2268): a quill over the line it writes. Cut with one notch and a
	 * heavy line so it stays a quill at 14px. Drawn here and only here.
	 */
	let { class: className = '' }: { class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	aria-hidden="true"
	focusable="false"
	class={['size-[1.15em] flex-none fill-current', className]}
>
	<path
		d="M22 1.5C13 1.8 6.4 6.2 4.6 14.6L4 18.5l2.6-.6C7.9 13 10.8 9.6 15.5 7.5c-3.6 2.8-6 6-7.4 10l3-.2c4.2-.4 7.3-2.7 9-6.4l-3.1.2 3.6-2.7C21.4 6.2 21.9 3.9 22 1.5z"
	/>
	<path d="M2.5 20h13v2.6h-13z" />
</svg>
