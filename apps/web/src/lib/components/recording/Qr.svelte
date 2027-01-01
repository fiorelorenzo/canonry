<!--
	LOR-2284: a QR code of a link, drawn here as one path so no outside service sees it. Always the
	light palette's ink on its paper, in both themes: phones read dark on light.
-->
<script lang="ts">
	import { encode } from 'uqr';

	let { value, label, class: className = '' }: { value: string; label: string; class?: string } =
		$props();

	const code = $derived(encode(value, { ecc: 'M', border: 2 }));
	const path = $derived(
		code.data
			.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')))
			.join('')
	);
</script>

<svg
	class={['rounded-2xl', className]}
	viewBox="0 0 {code.size} {code.size}"
	role="img"
	aria-label={label}
	shape-rendering="crispEdges"
	data-qr={value}
>
	<rect width={code.size} height={code.size} fill="var(--light-paper)" />
	<path d={path} fill="var(--light-ink)" />
</svg>
