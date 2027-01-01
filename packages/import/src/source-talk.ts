/**
 * A model writes about the note now and then ("its proper name is not given in the note"), and
 * such a sentence would become canon. Code takes off only a sentence plainly about the note
 * itself, in English and Italian: one that says something is or is not in "the note", or that
 * "the note does not say". A document, a source or an entry can be a thing of the world, so
 * those words take nothing off. A sentence the page holds is the GM's and stays. What goes is
 * handed back, for the import's page to show.
 */
import { normalizeForMatching } from './same-thing.js';

/** Where the reference to the note ends the clause: "in the note on the door" is a thing. */
const ENDS = '(?=\\s*(?:[.,;:!?)\\]("]|$))';
const NOTA = `(?:(?:nella|in questa) nota|negli appunti|in un['’]altra nota|in una nota separata)${ENDS}`;
const NOTE = `in (?:the|this|these|another|a separate) notes?${ENDS}`;
const DETTO =
	'(?:menzionat|citat|nominat|indicat|riportat|specificat|precisat|descritt|presentat)[oaie]';
const SAID =
	'(?:mentioned|referenced|named|listed|described|stated|specified|given|recorded|provided|indicated)';

const TALK = new RegExp(
	[
		`(?<![\\p{L}])${DETTO} (?:solo |soltanto )?${NOTA}`,
		`(?<![\\p{L}])non (?:è|viene) (?:stat[oa] )?${DETTO} (?:nel testo${ENDS}|${NOTA})`,
		`^(?:la|questa) nota non (?:dice|specifica|indica|riporta|precisa|nomina|menziona|descrive|fornisce)(?![\\p{L}])`,
		`^(?:il|questo) testo non (?:dice|specifica|indica|riporta|precisa|nomina|menziona)(?![\\p{L}])`,
		`(?<![\\p{L}])(?:dettagli|dettaglio|informazioni) ${NOTA}`,
		`\\b${SAID} (?:only )?${NOTE}`,
		`^(?:the|this) (?:note|text) does not (?:say|state|specify|name|give|mention|describe|indicate|record)\\b`,
		`^(?:the|these) notes do not (?:say|state|specify|name|give|mention|describe|indicate|record)\\b`
	].join('|'),
	'iu'
);

/** `text` without its sentences about the note that `source` does not hold, and those. */
export function withoutSourceTalk(
	text: string,
	source: string
): { text: string; removed: string[] } {
	const removed: string[] = [];
	let held: string | undefined;
	const kept = text
		.split('\n')
		.flatMap((line) => {
			const sentences = line.split(/(?<=[.!?…])\s+/).filter((sentence) => {
				if (!TALK.test(sentence)) return true;
				held ??= ` ${normalizeForMatching(source)} `;
				if (held.includes(` ${normalizeForMatching(sentence)} `)) return true;
				removed.push(sentence);
				return false;
			});
			const joined = sentences.join(' ');
			return joined || !line ? [joined] : [];
		})
		.join('\n');
	return removed.length === 0
		? { text, removed }
		: { text: kept.replace(/\n{3,}/g, '\n\n').trim(), removed };
}
