<!-- LOR-2287: what stands for a place with no picture: a road to it over quiet hills, drawn with
	the kinds' own shapes. -->
<script lang="ts">
	import { KIND_SHAPE } from '@canonry/map';

	let { class: className }: { class?: string } = $props();
</script>

<svg
	viewBox="0 0 300 300"
	preserveAspectRatio="xMidYMid slice"
	class={['bg-panel-2', className]}
	aria-hidden="true"
>
	<circle cx="214" cy="86" r="26" class="fill-selected-strong" />
	<path d="M0 196C58 150 112 152 168 184S262 206 300 180V300H0Z" class="fill-selected" />
	<path d="M0 236C66 206 128 214 190 236S266 250 300 232V300H0Z" class="fill-frame-2" />
	<path
		d="M58 300C70 262 162 268 160 236S110 214 128 182"
		fill="none"
		stroke-width="4"
		stroke-linecap="round"
		stroke-dasharray="2 12"
		class="stroke-ink"
	/>
	<path d={KIND_SHAPE.place} transform="translate(130 158) scale(1.05)" class="fill-kind-place" />
	<path
		d={KIND_SHAPE.character}
		transform="translate(52 274) scale(0.5)"
		class="fill-kind-character"
	/>
	<path
		d={KIND_SHAPE.character}
		transform="translate(80 283) scale(0.42)"
		class="fill-kind-faction"
	/>
</svg>
