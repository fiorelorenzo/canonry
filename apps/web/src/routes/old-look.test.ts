/**
 * LOR-1607: the two habits of the old look that a stylesheet cannot refuse. A label in mono
 * capitals (RD2: headings and labels are sentence case) and a warning or error box drawn by
 * hand (`Notice` and `Badge` carry the tone, with an icon or words).
 *
 * `NOT_YET_MOVED` names the files other cards of the redesign own. A file leaves the list when
 * its card moves it; a new file never joins it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

const NOT_YET_MOVED = new Set([
	'lib/components/ask/AskAnswerRow.svelte',
	'lib/components/ask/AskEntryPanel.svelte',
	'lib/components/auth/LocaleSwitcher.svelte',
	'lib/components/copilot/QuickAsk.svelte',
	'lib/components/entry/HistoryPanel.svelte',
	'lib/components/entry/LanguageControl.svelte',
	'lib/components/entry/RelationIntervalForm.svelte',
	'lib/components/entry/SessionOrdinalControl.svelte',
	'lib/components/kinds/KindsCatalogue.svelte',
	'lib/components/onboarding/LiveProposalFeed.svelte',
	'lib/components/players/EntryProseWithSecrets.svelte',
	'lib/components/proposals/ProposalDiffCard.svelte',
	'lib/components/relations/RelationTypeTable.svelte',
	'lib/components/works/WorkTree.svelte',
	'routes/auth/sign-in/+page.svelte',
	'routes/auth/sign-up/+page.svelte',
	'routes/settings/account/+page.svelte',
	'routes/settings/billing/+page.svelte',
	'routes/w/[universe]/ask/+page.svelte',
	'routes/w/[universe]/ask/[conversationId]/+page.svelte',
	'routes/w/[universe]/import/+page.svelte',
	'routes/w/[universe]/import/[job]/review/+page.svelte',
	'routes/w/[universe]/players/+page.svelte',
	'routes/w/[universe]/review/[proposal]/+page.svelte',
	'routes/w/[universe]/settings/+page.svelte',
	'routes/w/[universe]/works/+page.svelte',
	'routes/w/[universe]/works/[work]/[node]/+page.svelte'
]);

/** A filled button with a border is a control, not a box. */
const CONTROLS = new Set(['lib/components/ui/button/button.svelte']);

const UPPERCASE = /(?<![\w-])uppercase(?![\w-])/;
const HAND_DRAWN_BOX =
	/border-(?:warn|danger)\b[^"'`\n]*bg-(?:warn|danger)-bg|bg-(?:warn|danger)-bg[^"'`\n]*border-(?:warn|danger)\b/;

const FILES = readdirSync(SRC, { recursive: true, encoding: 'utf-8' })
	.filter((file) => file.endsWith('.svelte'))
	.sort();

/** Markup and styles without their comments, which are free to name the old look. */
function code(file: string): string {
	return readFileSync(SRC + file, 'utf-8').replace(
		/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
		''
	);
}

function offenders(pattern: RegExp): string[] {
	return FILES.filter(
		(file) => !NOT_YET_MOVED.has(file) && !CONTROLS.has(file) && pattern.test(code(file))
	);
}

describe('no route renders the old look', () => {
	it('walks every component, and the list of the unmoved names real files', () => {
		expect(FILES.length).toBeGreaterThan(100);
		expect([...NOT_YET_MOVED].filter((file) => !FILES.includes(file))).toEqual([]);
	});

	it('lists no file as unmoved once it has moved', () => {
		expect(
			[...NOT_YET_MOVED].filter((file) => {
				const source = code(file);
				return !UPPERCASE.test(source) && !HAND_DRAWN_BOX.test(source);
			})
		).toEqual([]);
	});

	it('writes no label in capitals', () => {
		expect(offenders(UPPERCASE)).toEqual([]);
	});

	// A world's kind is a stored value (`homebrew`): the catalogue's words are what a reader gets.
	it('prints no stored world kind', () => {
		expect(offenders(/(?<!=)\{\s*(?:universe|current|world)\??\.kind\s*\}/)).toEqual([]);
	});

	it('draws no warning or error box by hand', () => {
		expect(offenders(HAND_DRAWN_BOX)).toEqual([]);
	});
});
