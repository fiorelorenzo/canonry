<script lang="ts">
	/**
	 * B4 = B: a permanent badge marking what is not a person's own (`ai_accepted`), never in the
	 * copilot's own hue - that hue means "not yet accepted", and an accepted
	 * revision from a month ago is exactly the thing this badge must never say that about.
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import type { AuthorKind } from '@canonry/db/schema';

	let { kind, locale }: { kind: AuthorKind; locale: Locale } = $props();
	let t = $derived(messages(locale));
</script>

<!-- A person's own writing goes without saying. -->
{#if kind !== 'human'}
	<Badge variant="ok">{t.entry.history.revisionAiAccepted}</Badge>
{/if}
