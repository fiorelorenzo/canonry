/**
 * Which pictures each stage needs. A picture's file says what was asked, never in which stage,
 * so a later stage that asks the same thing reuses it instead of paying again.
 */
import { REFERENCE_ARM, type Arm } from './arms.js';
import {
	basePrompt,
	CHAIN,
	MARKED,
	regeneratePrompt,
	RETOUCHES,
	retouchPrompt,
	subjectPrompt,
	SUBJECTS,
	type Aspect,
	type Region,
	type Retouch
} from './cases.js';
import { REFERENCE_SUBJECTS, styleOf, STYLES, type ReferenceId } from './styles.js';

export type Kind = 'ref' | 'base' | 'subject' | 'retouch' | 'marked' | 'chain';

export interface Job {
	arm: Arm;
	style: string;
	kind: Kind;
	case: string;
	/** How many reference pictures of the style the model is given. */
	refs: number;
	aspect: Aspect;
	prompt: string;
	/** Input pictures, relative to the output directory. */
	inputs: string[];
	/** Where the picture goes, relative to the output directory. */
	file: string;
	/** What a judge is told the picture should show. */
	description?: string;
	/** The one change asked, for a retouch. */
	instruction?: string;
	changes?: Region | null;
}

export const refFile = (style: string, id: ReferenceId) => `refs/${style}/${id}.jpg`;
export const baseFile = (style: string) => `bases/${style}.jpg`;
export const pictureFile = (arm: string, style: string, name: string, refs = 0) =>
	`pictures/${arm}/${style}/${name}${refs > 0 ? `-r${refs}` : ''}.jpg`;

export function referenceJobs(styles: readonly string[], ids: readonly ReferenceId[]): Job[] {
	return styles.flatMap((style) =>
		ids.map((id) => {
			const aspect: Aspect = id === 2 ? '16:9' : '3:4';
			return {
				arm: REFERENCE_ARM,
				style,
				kind: 'ref' as const,
				case: `ref-${id}`,
				refs: 0,
				aspect,
				prompt: `${REFERENCE_SUBJECTS[id]}, ${styleOf(style).words}`,
				inputs: [],
				file: refFile(style, id)
			};
		})
	);
}

export function baseJobs(styles: readonly string[]): Job[] {
	return styles.map((style) => ({
		arm: REFERENCE_ARM,
		style,
		kind: 'base',
		case: 'base',
		refs: 0,
		aspect: '3:4',
		prompt: basePrompt(style),
		inputs: [],
		file: baseFile(style)
	}));
}

export function subjectJobs(arm: Arm, style: string, refs: number, ids?: readonly string[]): Job[] {
	const used = arm.takesImages ? refs : 0;
	return SUBJECTS.filter((s) => !ids || ids.includes(s.id)).map((subject) => ({
		arm,
		style,
		kind: 'subject',
		case: subject.id,
		refs: used,
		aspect: subject.aspect,
		prompt: subjectPrompt(subject, style, used),
		inputs: Array.from({ length: used }, (_, i) => refFile(style, (i + 1) as ReferenceId)),
		file: pictureFile(arm.id, style, subject.id, used),
		description: `${subject.name}. ${subject.description}`
	}));
}

/** `retouch` asked of `style`'s base picture, or of `source` when it continues a chain. An arm
 * that takes no picture draws a new one from the text, as the product does today. */
export function retouchJob(
	arm: Arm,
	style: string,
	retouch: Retouch,
	kind: 'retouch' | 'marked' | 'chain' = 'retouch',
	source = baseFile(style)
): Job {
	const name = kind === 'chain' ? `${CHAIN.from}-then-${retouch.id}` : retouch.id;
	return {
		arm,
		style,
		kind,
		case: name,
		refs: 0,
		aspect: '3:4',
		prompt: arm.takesImages
			? retouchPrompt(retouch.instruction)
			: regeneratePrompt(style, retouch.instruction),
		inputs: arm.takesImages ? [source] : [],
		file: pictureFile(arm.id, style, name),
		instruction: retouch.instruction,
		changes: retouch.changes
	};
}

export function retouchOf(id: string): Retouch {
	const found = RETOUCHES.find((r) => r.id === id);
	if (!found) throw new Error(`no retouch "${id}"`);
	return found;
}

/** Round one: two styles far apart, one person, one place, one retouch each. */
export const ROUND_ONE = [
	{ style: 'ink-wash', retouch: 'looks-at-us' },
	{ style: 'woodcut', retouch: 'no-rat' }
] as const;

export function roundOne(arms: readonly Arm[]): Job[] {
	return arms.flatMap((arm) =>
		ROUND_ONE.flatMap(({ style, retouch }) => [
			...subjectJobs(arm, style, 0, ['woman', 'inn']),
			retouchJob(arm, style, retouchOf(retouch))
		])
	);
}

/** Round two draws the styles the six retouches are asked on. */
export const ROUND_TWO_STYLES: readonly string[] = RETOUCHES.map((r) => r.style);

/** Which arms also draw which styles with reference pictures, and with how many. */
export interface ReferencePlan {
	refs: number;
	styles: readonly string[];
	arms: readonly string[];
}

export function roundTwo(arms: readonly Arm[], references: readonly ReferencePlan[]): Job[] {
	return arms.flatMap((arm) => [
		...ROUND_TWO_STYLES.flatMap((style) => subjectJobs(arm, style, 0)),
		...references
			.filter((plan) => plan.arms.includes(arm.id))
			.flatMap(({ refs, styles }) => styles.flatMap((style) => subjectJobs(arm, style, refs))),
		...RETOUCHES.map((r) => retouchJob(arm, r.style, r)),
		retouchJob(arm, MARKED.style, MARKED, 'marked'),
		retouchJob(
			arm,
			retouchOf(CHAIN.from).style,
			retouchOf(CHAIN.then),
			'chain',
			pictureFile(arm.id, retouchOf(CHAIN.from).style, CHAIN.from)
		)
	]);
}

export const PROPOSED_STYLES = STYLES.filter((s) => !s.dropped);

/** The three example pictures of every proposed style, drawn by the winner. */
export function exampleJobs(arm: Arm, refs: number): Job[] {
	return PROPOSED_STYLES.flatMap((style) => subjectJobs(arm, style.slug, refs));
}
