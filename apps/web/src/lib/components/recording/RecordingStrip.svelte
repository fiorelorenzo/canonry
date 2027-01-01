<!-- The seam the recorder fills (LOR-2283): renders nothing until it is built. -->
<script lang="ts">
	import type { Locale } from '#lib/i18n/index.ts';

	let {
		world,
		sessionEntityId,
		locale,
		ended
	}: {
		world: string;
		sessionEntityId: string | null;
		locale: Locale;
		ended: (recordingId: string) => void;
	} = $props();

	void [() => world, () => sessionEntityId, () => locale, () => ended];
</script>
