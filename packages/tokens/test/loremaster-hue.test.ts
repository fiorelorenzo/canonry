/**
 * RD3: amber belongs to the Loremaster and to nothing else. A button, a link, a warning
 * or a selection painted with it is a violated rule, so the files that may name a
 * Loremaster token are listed here, each with what of the Loremaster's it draws.
 *
 * Read off the source of both apps: the `*-lore*` utilities, `var(--color-lore*)`, the
 * proposed line (`line-proposed`, which is amber) and the `lore` badge variant. A new
 * file fails until it is listed, and a listed file that stops using them fails too.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APPS = fileURLToPath(new URL('../../../apps/', import.meta.url));

const ALLOWED: Record<string, string> = {
	'landing/src/lib/components/home/Opening.svelte': 'the sentence the example proposes (RD3)',
	'landing/src/lib/components/Mark.svelte': "the mark's dots, what is proposed (RD4)",
	'web/src/lib/components/ai/AiMarkedParagraph.svelte': 'the marker on AI wording (C1)',
	'web/src/lib/components/ai/aiMarking.ts': 'the dashed line under AI wording (C1)',
	'web/src/lib/components/brand/Mark.svelte': "the mark's dots, what is proposed (RD4)",
	'web/src/lib/components/copilot/AnswerText.svelte': 'where his answer is being written',
	'web/src/lib/components/copilot/AskField.svelte': "the send of the Loremaster's own bar",
	'web/src/lib/components/copilot/TurnProposalCard.svelte': 'the words he proposes (RD3)',
	'web/src/lib/components/copilot/TurnSources.svelte': 'the line beside what he was read',
	'web/src/lib/components/copilot/TurnView.svelte': 'the dots while he looks for an answer',
	'web/src/lib/components/entries/EntryPreview.svelte': 'how many proposals wait on an entry',
	'web/src/lib/components/entries/EntryTable.svelte': 'the badge of an entry a proposal waits on',
	'web/src/lib/components/entry/EntryReview.svelte': 'the button that asks it to draft',
	'web/src/lib/components/loremaster/LoremasterGallery.svelte':
		'the gallery of his face, on its own ground (RD5)',
	'web/src/lib/components/map/LineMark.svelte': 'the line of a proposed link (RD3)',
	'web/src/lib/components/players/EntryProseWithSecrets.svelte': 'a proposal waiting on a block',
	'web/src/lib/components/media/Studio.svelte': 'the buttons that ask it to draw and retouch',
	'web/src/lib/components/proposals/DecisionCard.svelte': 'the button that asks it to draft',
	'web/src/lib/components/proposals/DecisionQueue.svelte': 'the button that asks it to draft',
	'web/src/lib/components/proposals/ImportJobNotice.svelte': 'the extraction at work',
	'web/src/lib/components/proposals/ProposalDiffCard.svelte': 'what a proposal would change',
	'web/src/lib/components/recording/EveningView.svelte':
		'the dashed line under a recap he wrote, until it is kept (C1)',
	'web/src/lib/components/shell/PhoneNav.svelte': 'the count of what is proposed (RD7)',
	'web/src/lib/components/shell/Sidebar.svelte': 'the count of what is proposed (RD7)',
	'web/src/lib/components/ui/badge/badge.svelte': 'defines the `lore` variant',
	'web/src/lib/components/ui/button/button.svelte': 'defines the `lore` variant',
	'web/src/lib/components/overview/WaitingCard.svelte': 'what waits on the GM, on the overview',
	'web/src/lib/components/ui/card/card.svelte': 'defines the `lore` surface',
	'web/src/lib/components/ui/chip/chip.svelte': 'the chip of a proposed name',
	'web/src/lib/components/ui/kind-symbol/kind-symbol.svelte': 'the symbol of a proposed entry',
	'web/src/lib/components/ui/proposal-frame/proposal-frame.svelte': 'the frame of a proposal',
	'web/src/routes/dev/ai-marking/+page.svelte': 'gallery of the AI marks',
	'web/src/routes/dev/ui/+page.svelte': 'gallery of the line grammar and variants',
	'landing/src/lib/components/home/Opening.svelte': 'the sentence the example proposes (RD3)',
	'landing/src/lib/components/Mark.svelte': "the mark's dots, what is proposed (RD4)",
	'web/src/lib/components/ai/AiMarkedParagraph.svelte': 'the marker on AI wording (C1)',
	'web/src/lib/components/ai/aiMarking.ts': 'the dashed line under AI wording (C1)',
	'web/src/lib/components/brand/Mark.svelte': "the mark's dots, what is proposed (RD4)",
	'web/src/lib/components/copilot/AnswerText.svelte': 'where his answer is being written',
	'web/src/lib/components/copilot/AskField.svelte': "the send of the Loremaster's own bar",
	'web/src/lib/components/copilot/TurnProposalCard.svelte': 'the words he proposes (RD3)',
	'web/src/lib/components/copilot/TurnSources.svelte': 'the line beside what he was read',
	'web/src/lib/components/copilot/TurnView.svelte': 'the dots while he looks for an answer',
	'web/src/lib/components/entries/EntryPreview.svelte': 'how many proposals wait on an entry',
	'web/src/lib/components/entries/EntryTable.svelte': 'the badge of an entry a proposal waits on',
	'web/src/lib/components/entry/EntryReview.svelte': 'the button that asks it to draft',
	'web/src/lib/components/loremaster/LoremasterGallery.svelte':
		'the gallery of his face, on its own ground (RD5)',
	'web/src/lib/components/map/LineMark.svelte': 'the line of a proposed link (RD3)',
	'web/src/lib/components/players/EntryProseWithSecrets.svelte': 'a proposal waiting on a block',
	'web/src/lib/components/media/Studio.svelte': 'the buttons that ask it to draw and retouch',
	'web/src/lib/components/proposals/DecisionCard.svelte': 'the button that asks it to draft',
	'web/src/lib/components/proposals/DecisionQueue.svelte': 'the button that asks it to draft',
	'web/src/lib/components/proposals/ImportJobNotice.svelte': 'the extraction at work',
	'web/src/lib/components/proposals/ProposalDiffCard.svelte': 'what a proposal would change',
	'web/src/lib/components/recording/EveningView.svelte':
		'the dashed line under a recap he wrote, until it is kept (C1)',
	'web/src/lib/components/shell/PhoneNav.svelte': 'the count of what is proposed (RD7)',
	'web/src/lib/components/shell/Sidebar.svelte': 'the count of what is proposed (RD7)',
	'web/src/lib/components/ui/badge/badge.svelte': 'defines the `lore` variant',
	'web/src/lib/components/ui/button/button.svelte': 'defines the `lore` variant',
	'web/src/lib/components/overview/WaitingCard.svelte': 'what waits on the GM, on the overview',
	'web/src/lib/components/ui/card/card.svelte': 'defines the `lore` surface',
	'web/src/lib/components/ui/chip/chip.svelte': 'the chip of a proposed name',
	'web/src/lib/components/ui/kind-symbol/kind-symbol.svelte': 'the symbol of a proposed entry',
	'web/src/lib/components/ui/proposal-frame/proposal-frame.svelte': 'the frame of a proposal',
	'web/src/routes/dev/ai-marking/+page.svelte': 'gallery of the AI marks',
	'web/src/routes/dev/ui/+page.svelte': 'gallery of the line grammar and variants',
};

const UTILITY =
	/(?<![\w-])(?:bg|text|border(?:-[trblxy])?|ring|outline|fill|stroke|decoration|accent|caret|from|via|to|divide)-(?:on-lore(?:-fill)?|lore(?:-strong|-bg|-line|-fill|-shade)?)(?![\w-])/;
const OTHER = /var\(--color-(?:on-)?lore|(?<![\w-])line-proposed(?![\w-])|variant="lore"/;

function sources(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(`${APPS}${dir}`, { withFileTypes: true })) {
		const rel = `${dir}/${entry.name}`;
		if (entry.isDirectory()) {
			if (entry.name !== 'paraglide') sources(rel, out);
		} else if (/\.(svelte|ts|css)$/.test(entry.name) && !/\.(test|spec)\.ts$/.test(entry.name))
			out.push(rel);
	}
	return out;
}

const ALL = [...sources('web/src'), ...sources('landing/src')];
const using = ALL.filter((file) => {
	const source = readFileSync(`${APPS}${file}`, 'utf-8');
	return UTILITY.test(source) || OTHER.test(source);
});

describe("the Loremaster's amber is the Loremaster's alone", () => {
	it('walks both apps and recognises each way of naming the hue', () => {
		expect(ALL.length).toBeGreaterThan(250);
		for (const use of ['class="hover:bg-lore-bg"', 'border-l-lore', 'text-on-lore'])
			expect(UTILITY.test(use), use).toBe(true);
		for (const use of ['var(--color-lore-line)', 'line-proposed text-ink', 'variant="lore"'])
			expect(OTHER.test(use), use).toBe(true);
		expect(UTILITY.test('lore-master bg-selected')).toBe(false);
	});

	it('is named by the listed Loremaster files and no others', () => {
		expect([...using].sort()).toEqual(Object.keys(ALLOWED).sort());
	});
});
