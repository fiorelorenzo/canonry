/**
 * SPEC.md §17 rule one (issue #123): why a character drafted ahead of play exists, written to
 * the GM in the language they read, never in the canon's own (that is
 * `WarmCandidate.contentLanguage`, language.ts).
 */
import type { Locale } from '@canonry/lang';

export const NPC_DRAFT_RATIONALE: Record<Locale, string> = {
	en: 'Prepared ahead of play: a character the party could meet at this place.',
	it: 'Preparato prima di giocare: un personaggio che il gruppo potrebbe incontrare in questo luogo.'
};
