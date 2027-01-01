/**
 * Prompt composition (#65, #66, SPEC.md §9: "the prompt is built from the entry's content
 * plus the style modifier"). Pure and DB-free: the world's style words are read by the caller, markdown/mention cleanup is the caller's job (apps/web already owns
 * a DB-free stripMentionSyntax) - this module only ever concatenates strings, which makes
 * it trivial to unit test and impossible to accidentally query anything from.
 *
 * #258: the feature decides the framing clause, because a scene is not a portrait of a
 * place. What that clause is actually worth was measured rather than assumed, and it is
 * smaller than it looks: asking Replicate for a 16:9 canvas is already enough to stop a
 * model painting a face, on every candidate tried. What the clause buys is how much of the
 * entry the picture shows (adherence 0.625 to 0.708 on the same model, and one case that
 * both judges refused outright without it). docs/models.md's `scene` section is the table.
 */
import type { PictureFeature } from './generate.js';
import type { Region } from './region.js';

const MAX_DESCRIPTION_CHARS = 600;

/**
 * What a scene prompt says that a portrait prompt does not (#258). Three clauses: "wide
 * establishing view" moves the camera back, "the place itself" names the subject as a
 * location instead of whoever the entry text mentions, and "no posed figure" is what stops a
 * model reading "Aldric Vane drinks here" as an instruction to paint Aldric Vane. Every
 * candidate in the bench ran with this exact string, so the table in docs/models.md ranks
 * models and not prompts, and the control arm ran without it so the clause's own
 * contribution is a number there too.
 */
const SCENE_FRAMING =
	'a wide establishing view of the place itself, no posed figure filling the frame';

/** Only 'scene' adds a clause. Portrait and its variant batch keep the prompt they have
 * always had, so nothing about either changes shape because this exists. */
const FRAMING_BY_FEATURE: Partial<Record<PictureFeature, string>> = { scene: SCENE_FRAMING };

export interface ComposePromptInput {
	name: string;
	/** Entry body, already stripped of markdown/mention syntax by the caller. */
	description: string;
	/** The world's style words, null for no style. */
	styleModifier: string | null;
	/** Which image this prompt is for (#258). Required rather than defaulted: a caller
	 * that forgets to say silently gets portrait framing for a scene, which is the exact
	 * defect the in-body path had before this. */
	feature: PictureFeature;
}

/** Truncates on a word boundary rather than mid-word, so a cut description still reads
 * like a sentence fragment instead of a broken token. */
function truncate(text: string, maxChars: number): string {
	const trimmed = text.trim();
	if (trimmed.length <= maxChars) return trimmed;
	const slice = trimmed.slice(0, maxChars);
	const lastSpace = slice.lastIndexOf(' ');
	return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trimEnd();
}

/** The part of an entry's text a picture is drawn from. */
export const pictureDescription = (text: string): string => truncate(text, MAX_DESCRIPTION_CHARS);

export function composePrompt(input: ComposePromptInput): string {
	const description = pictureDescription(input.description);
	const clauses = [description.length > 0 ? `${input.name}. ${description}` : input.name];
	const framing = FRAMING_BY_FEATURE[input.feature];
	if (framing) clauses.push(framing);
	const trimmedStyle = input.styleModifier?.trim();
	if (trimmedStyle) clauses.push(trimmedStyle);
	return clauses.join(', ');
}

/** What a retouch asks the model, as measured (`docs/models.md`, 1 January 2027). */
export function retouchPrompt(instruction: string, region?: Region): string {
	// The model sees no mark, so the marked box is told to it in words (LOR-2265).
	const percent = (share: number) => Math.round(share * 100);
	const where = region
		? ` The change is inside the box from ${percent(region.x)}% to ${percent(region.x + region.w)}% of the width from the left, and from ${percent(region.y)}% to ${percent(region.y + region.h)}% of the height from the top.`
		: '';
	return `Edit this picture. Change only this: ${instruction}${where} Keep everything else exactly as it is: the same people and faces, the same drawing style, palette, framing and composition. Add no lettering, signature or border.`;
}
