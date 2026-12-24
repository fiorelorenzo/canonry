<script lang="ts">
	/** A GM-only entry as the table screen marks it (LOR-1795). */
	import LockIcon from '@lucide/svelte/icons/lock';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { locale, class: className }: { locale: Locale; class?: string } = $props();
</script>

<Badge icon={LockIcon} class={className}>{messages(locale).table.onlyYou}</Badge>
