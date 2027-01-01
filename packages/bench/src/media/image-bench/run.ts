/**
 * The image model study (LOR-2270): which model draws a world's pictures in its style, and
 * retouches them, for the least. `docs/models.md` has the table this produced.
 *
 *   BENCH_APPROVED_USD=5 vera secret run canonry-env -- \
 *     pnpm --filter @canonry/bench image-bench -- --out <dir>
 *
 * One command does everything that is missing and nothing that is already on disk: references,
 * round one, round two with the finalists, the winner's style examples, the judges, the numbers,
 * the contact sheets and the report. A stage alone is `refs`, `one`, `two`, `examples`, `judge`,
 * `sheets` or `report`; `plan` says what is missing and what it would cost, and spends nothing.
 *
 * It spends gateway and Replicate credit that production runs on, under the caps of `ledger.ts`.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { dataDir, loadEnv } from '../../env.js';
import { approvedUsd, DAY_LIMIT_USD, openSpendLedger } from '../../spend.js';
import { ARMS, armOf, type Arm } from './arms.js';
import { MARKED, RETOUCHES } from './cases.js';
import {
	crop,
	fromRgb,
	gray,
	rgb,
	sheet,
	shrunk,
	sizeOf,
	strip,
	toJpeg,
	type Sheet
} from './images.js';
import {
	baseFile,
	baseJobs,
	exampleJobs,
	pictureFile,
	PROPOSED_STYLES,
	referenceJobs,
	refFile,
	ROUND_ONE,
	ROUND_TWO_STYLES,
	roundOne,
	roundTwo,
	type Job,
	type ReferencePlan
} from './jobs.js';
import {
	COHERENCE_QUESTION,
	judge,
	JUDGE_MODELS,
	PICTURE_QUESTION,
	RETOUCH_QUESTION,
	type Question
} from './judge.js';
import { CEILING_USD, openStudyLedger, SpendStop, type Provider } from './ledger.js';
import { alignment, blend, seam, ssim, type Box } from './pixels.js';
import { draw, providerOf, reservation, type Money } from './providers.js';
import {
	agreement,
	coherenceSchema,
	confirmedFlaw,
	FLAW_KEYS,
	mean,
	median,
	pictureSchema,
	pictureUsable,
	retouchSchema,
	retouchUsable,
	type CoherenceVerdict,
	type PictureVerdict,
	type RetouchVerdict
} from './score.js';
import { STYLES, styleOf } from './styles.js';

/** What round one and the contact sheets chose. Changing them reruns only what is new. */
const FINALISTS: readonly string[] = [
	'muse-image-2',
	'qwen-image-3.5',
	'seedream-5.5',
	'nano-banana-3'
];
const WINNER = { arm: 'muse-image-2', refs: 0 };
/** Round two draws these styles again with reference pictures, to compare with words alone.
 * Two arms only: the study's ceiling does not hold all four. */
const REFERENCED_ARMS = ['muse-image-2', 'seedream-5.5'];
const REFERENCES: readonly ReferencePlan[] = [
	{ refs: 3, styles: ['ink-wash', 'graphic-novel', 'stained-glass'], arms: REFERENCED_ARMS },
	{ refs: 1, styles: ['graphic-novel', 'stained-glass'], arms: REFERENCED_ARMS }
];

const GATEWAY_AT_ONCE = 4;
const JUDGE_SIDE = 768;
const COMPARE = { width: 432, height: 576 };

const { values: flags, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		out: { type: 'string' },
		arm: { type: 'string' },
		ceiling: { type: 'string' }
	},
	// `pnpm run x -- --flag` hands the script the `--` too.
	args: process.argv.slice(2).filter((a) => a !== '--')
});
const out = path.resolve(flags.out ?? path.join(dataDir, 'image-bench'));
const onlyArms = flags.arm?.split(',').map(armOf);
const at = (relative: string) => path.join(out, relative);
const sidecar = (file: string, kind: string) => at(file.replace(/\.jpg$/, `.${kind}.json`));

function readJson<T>(file: string, schema: z.ZodType<T>): T | undefined {
	if (!existsSync(file)) return undefined;
	return schema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function writeJson(file: string, value: unknown): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, '\t')}\n`);
}

const madeSchema = z.object({
	costUsd: z.number(),
	seconds: z.number(),
	width: z.number(),
	height: z.number(),
	notes: z.array(z.string())
});

function openMoney(): Money & { study: ReturnType<typeof openStudyLedger> } {
	loadEnv();
	const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
	const day = openSpendLedger({
		run: `image-bench-${stamp}-${process.pid}`,
		suites: ['image-bench'],
		worlds: []
	});
	// The repository's rule for a script: what is left of the day, or what was approved.
	const approved = approvedUsd(process.env.BENCH_APPROVED_USD);
	const ledgerFile = at('spend.jsonl');
	const spent = openStudyLedger(ledgerFile).spentUsd();
	const allowed = approved ?? Math.max(0, DAY_LIMIT_USD - day.today());
	const ceiling = Math.min(CEILING_USD, Number(flags.ceiling ?? CEILING_USD), spent + allowed);
	const study = openStudyLedger(ledgerFile, ceiling);
	console.log(
		`spent ${spent.toFixed(3)} USD of the study, ceiling for this run ${ceiling.toFixed(2)}`
	);
	return { study, day };
}

const stopped = new Set<'study' | Provider>();
/** Arms that billed more than was reserved for them: nothing more is asked of them. */
const overbilled = new Set<Arm>();

function noteStop(error: SpendStop): void {
	if (!stopped.has(error.scope)) console.error(`STOP (${error.scope}): ${error.message}`);
	stopped.add(error.scope);
}

async function makePicture(money: Money, job: Job): Promise<void> {
	const label = `${job.arm.id}/${job.style}/${job.case}-r${job.refs}`;
	const images = await Promise.all(job.inputs.map((input) => shrunk(at(input), 1536)));
	const picture = await draw(
		money,
		job.arm,
		{ prompt: job.prompt, images, aspect: job.aspect },
		label
	);
	mkdirSync(path.dirname(at(job.file)), { recursive: true });
	// A base is cut to exactly 3:4, so that a retouch can be laid over it pixel for pixel.
	const jpeg = await toJpeg(
		picture.bytes,
		job.kind === 'base' ? { width: 864, height: 1152 } : undefined
	);
	writeFileSync(at(job.file), jpeg);
	const size = await sizeOf(jpeg);
	writeJson(sidecar(job.file, 'made'), {
		arm: job.arm.id,
		model: job.arm.slug,
		style: job.style,
		case: job.case,
		refs: job.refs,
		prompt: job.prompt,
		costUsd: picture.costUsd,
		seconds: Math.round(picture.seconds * 10) / 10,
		...size,
		notes: picture.notes,
		at: new Date().toISOString()
	});
	rmSync(sidecar(job.file, 'error'), { force: true });
	if (picture.costUsd > reservation(job.arm, job.inputs.length) + 1e-9) {
		overbilled.add(job.arm);
		console.error(`STOP (${job.arm.id}): billed ${picture.costUsd} USD, above its reservation`);
	}
	console.log(
		`${label}: ${size.width}x${size.height}, ${picture.costUsd.toFixed(4)} USD, ${picture.seconds.toFixed(1)} s`
	);
}

/** Makes what is missing: the gateway's a few at a time, Replicate's one at a time. */
async function execute(money: Money, jobs: readonly Job[]): Promise<void> {
	const wanted = new Map<string, Job>();
	for (const job of jobs) {
		if (onlyArms && job.arm.id !== 'reference' && !onlyArms.includes(job.arm)) continue;
		if (!existsSync(at(job.file))) wanted.set(job.file, job);
	}
	const queues: Record<Provider, Job[]> = { gateway: [], replicate: [] };
	for (const job of wanted.values()) queues[providerOf(job.arm)].push(job);

	async function work(provider: Provider): Promise<void> {
		const queue = queues[provider];
		for (let job = queue.shift(); job; job = queue.shift()) {
			if (stopped.has('study') || stopped.has(provider)) return;
			if (overbilled.has(job.arm)) continue;
			const missing = job.inputs.find((input) => !existsSync(at(input)));
			if (missing) {
				console.error(`${job.file}: its input ${missing} is not there`);
				continue;
			}
			try {
				await makePicture(money, job);
			} catch (error) {
				if (error instanceof SpendStop) {
					noteStop(error);
					continue;
				}
				const message = error instanceof Error ? error.message : String(error);
				writeJson(sidecar(job.file, 'error'), { message, at: new Date().toISOString() });
				console.error(`${job.file}: ${message.slice(0, 400)}`);
			}
		}
	}

	await Promise.all([
		...Array.from({ length: GATEWAY_AT_ONCE }, () => work('gateway')),
		work('replicate')
	]);
}

async function refsStage(money: Money): Promise<void> {
	const referred = new Set(REFERENCES.flatMap((r) => r.styles));
	await execute(money, [
		...referenceJobs(ROUND_TWO_STYLES, ['anchor']),
		...referenceJobs([...referred], [1, 2, 3]),
		...baseJobs(ROUND_TWO_STYLES)
	]);
}

const finalists = () => FINALISTS.map(armOf);

async function twoStage(money: Money): Promise<void> {
	const jobs = roundTwo(onlyArms ?? finalists(), REFERENCES);
	// A chain starts from a retouch of this same stage.
	await execute(
		money,
		jobs.filter((j) => j.kind !== 'chain')
	);
	await execute(
		money,
		jobs.filter((j) => j.kind === 'chain')
	);
}

async function examplesStage(money: Money): Promise<void> {
	const jobs = exampleJobs(armOf(WINNER.arm), WINNER.refs);
	const slugs = PROPOSED_STYLES.map((s) => s.slug);
	await execute(
		money,
		referenceJobs(
			slugs.filter((slug) => !existsSync(at(refFile(slug, 'anchor')))),
			['anchor']
		)
	);
	if (WINNER.refs > 0) await execute(money, referenceJobs(slugs, [1, 2, 3]));
	await execute(money, jobs);
	for (const job of jobs) {
		if (!existsSync(at(job.file))) continue;
		const to = at(`style-examples/${job.style}/${job.case}.jpg`);
		mkdirSync(path.dirname(to), { recursive: true });
		copyFileSync(at(job.file), to);
	}
	writeJson(
		at('style-examples/styles.json'),
		PROPOSED_STYLES.map((s) => ({
			...s,
			model: armOf(WINNER.arm).slug,
			referencePictures: WINNER.refs
		}))
	);
	await writeSheet('5-style-examples', {
		title: `The proposed styles, drawn by ${armOf(WINNER.arm).label}`,
		columns: ['woman', 'inn', 'ledger'],
		rows: PROPOSED_STYLES.map((style) => ({
			label: `${style.en} / ${style.it}`,
			cells: jobs.filter((j) => j.style === style.slug).map((j) => cellOf(j.file, j.case))
		}))
	});
}

/** Every picture the stages ask of an arm, each once. */
function allJobs(): Job[] {
	const examples = exampleJobs(armOf(WINNER.arm), WINNER.refs);
	const jobs = [...roundOne(ARMS), ...roundTwo(finalists(), REFERENCES), ...examples];
	return [...new Map(jobs.map((j) => [j.file, j])).values()];
}

const boxSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const boxesSchema = z.object({ face: boxSchema, rat: boxSchema, torso: boxSchema });

/** The boxes of a base picture, labelled by hand beside it: the numbers that need them are
 * left out without. */
const boxesOf = (style: string) => readJson(sidecar(baseFile(style), 'boxes'), boxesSchema);

const metricsSchema = z.object({
	/** Structural similarity outside what was asked to change. */
	outside: z.number().nullable(),
	/** The same inside the face, when the face was not to change. */
	face: z.number().nullable(),
	/** How far the drawing moved, in pixels of a 432 wide picture. */
	drift: z.number(),
	edgeMatch: z.number(),
	/** Marked region only: mean RGB step at the blend's border. */
	seam: z.number().nullable()
});

async function measure(job: Job): Promise<void> {
	const source =
		job.kind === 'chain' ? baseFile(job.style) : (job.inputs[0] ?? baseFile(job.style));
	const boxes = boxesOf(job.style);
	const whole: Box | undefined = job.changes && boxes ? boxes[job.changes] : undefined;
	const [before, after] = await Promise.all([
		gray(at(source), COMPARE),
		gray(at(job.file), COMPARE)
	]);
	const local = job.changes !== null;
	const moved = alignment(before, after, { except: whole });
	let seamStep: number | null = null;
	if (job.kind === 'marked' && whole) {
		const size = await sizeOf(at(source));
		const [base, edit] = await Promise.all([rgb(at(source), size), rgb(at(job.file), size)]);
		seamStep = seam(base, edit, size.width, size.height, whole);
		writeFileSync(
			at(job.file.replace(/\.jpg$/, '-blended.jpg')),
			await fromRgb(blend(base, edit, size.width, size.height, whole), size)
		);
	}
	writeJson(sidecar(job.file, 'metrics'), {
		outside: local && whole ? ssim(before, after, { except: whole }) : null,
		face:
			local && boxes && job.changes !== 'face' ? ssim(before, after, { within: boxes.face }) : null,
		drift: Math.round(Math.hypot(moved.dx, moved.dy) * 10) / 10,
		edgeMatch: moved.match,
		seam: seamStep
	});
}

const verdictsSchema = <T>(schema: z.ZodType<T>) => z.record(z.string(), schema);

const isEdit = (job: Job) => job.instruction !== undefined;

/** Asks both judges what is not on disk yet. */
async function askBoth<T>(
	money: Money,
	file: string,
	schema: z.ZodType<T>,
	question: () => Promise<Question<T>>
): Promise<void> {
	const done = readJson(file, verdictsSchema(schema)) ?? {};
	const missing = JUDGE_MODELS.filter((model) => !(model in done));
	if (missing.length === 0) return;
	const asked = await question();
	for (const model of missing) {
		if (stopped.has('study') || stopped.has('gateway')) break;
		try {
			done[model] = await judge(
				money,
				model,
				asked,
				`judge ${model} ${file.slice(out.length + 1)}`
			);
		} catch (error) {
			if (error instanceof SpendStop) noteStop(error);
			else console.error(`${file} ${model}: ${error instanceof Error ? error.message : error}`);
		}
	}
	writeJson(file, done);
}

async function inPool<T>(items: readonly T[], size: number, work: (item: T) => Promise<void>) {
	const queue = [...items];
	await Promise.all(
		Array.from({ length: size }, async () => {
			for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
		})
	);
}

/** Pictures of one arm, style and condition that show all three subjects. */
function subjectGroups(jobs: readonly Job[]): Job[][] {
	const groups = new Map<string, Job[]>();
	for (const job of jobs) {
		if (job.kind !== 'subject' || !existsSync(at(job.file))) continue;
		const key = `${job.arm.id}/${job.style}/${job.refs}`;
		groups.set(key, [...(groups.get(key) ?? []), job]);
	}
	return [...groups.values()].filter((g) => g.length === 3);
}

const coherenceFile = (job: Job) =>
	at(pictureFile(job.arm.id, job.style, 'coherence', job.refs)).replace(/\.jpg$/, '.judge.json');

async function judgeStage(money: Money): Promise<void> {
	const made = allJobs().filter((job) => existsSync(at(job.file)));
	for (const job of made.filter(isEdit)) await measure(job);
	await inPool(made, 6, async (job) => {
		if (job.instruction === undefined) {
			await askBoth(money, sidecar(job.file, 'judge'), pictureSchema, async () => ({
				text: PICTURE_QUESTION(job.description!),
				schema: pictureSchema,
				images: [
					await shrunk(at(refFile(job.style, 'anchor')), JUDGE_SIDE),
					await shrunk(at(job.file), JUDGE_SIDE)
				]
			}));
			return;
		}
		const blended = job.file.replace(/\.jpg$/, '-blended.jpg');
		for (const file of job.kind === 'marked' && existsSync(at(blended))
			? [job.file, blended]
			: [job.file]) {
			await askBoth(money, sidecar(file, 'judge'), retouchSchema, async () => ({
				text: RETOUCH_QUESTION(job.instruction!),
				schema: retouchSchema,
				images: [
					await shrunk(at(job.inputs[0] ?? baseFile(job.style)), JUDGE_SIDE),
					await shrunk(at(file), JUDGE_SIDE)
				]
			}));
		}
	});
	await inPool(subjectGroups(made), 6, (group) =>
		askBoth(money, coherenceFile(group[0]!), coherenceSchema, async () => ({
			text: COHERENCE_QUESTION,
			schema: coherenceSchema,
			images: [await strip(group.map((job) => at(job.file)))]
		}))
	);
}

const noteOf = (job: Job): string => {
	const made = readJson(sidecar(job.file, 'made'), madeSchema);
	if (made) return `${made.seconds.toFixed(0)} s, $${made.costUsd.toFixed(3)}`;
	return existsSync(sidecar(job.file, 'error')) ? 'failed' : 'not made';
};

const cellOf = (file: string, note: string) => ({
	file: existsSync(at(file)) ? at(file) : null,
	note
});

async function writeSheet(name: string, spec: Sheet): Promise<void> {
	if (spec.rows.every((row) => row.cells.every((cell) => cell.file === null))) return;
	const file = at(`sheets/${name}.jpg`);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, await sheet(spec));
	console.log(`sheet ${file}`);
}

async function sheetsStage(): Promise<void> {
	const styles = STYLES.map((s) => s.slug);
	await writeSheet('0-references', {
		title: 'Curated references (anchor: judges only; 1-3: given to models) and retouch bases',
		columns: ['anchor', '1', '2', '3', 'base'],
		rows: styles.map((style) => ({
			label: styleOf(style).en,
			cells: [
				...(['anchor', 1, 2, 3] as const).map((id) => cellOf(refFile(style, id), `${id}`)),
				cellOf(baseFile(style), 'base')
			]
		}))
	});

	const one = roundOne(ARMS);
	for (const { style } of ROUND_ONE) {
		const ofStyle = one.filter((j) => j.style === style);
		const retouch = ofStyle.find(isEdit)!;
		await writeSheet(`1-round-one-${style}`, {
			title: `Round one, ${styleOf(style).en}. Retouch asked: ${retouch.instruction}`,
			columns: ['person', 'place', 'before', 'retouch'],
			rows: ARMS.map((arm) => {
				const jobs = ofStyle.filter((j) => j.arm === arm);
				return {
					label: arm.label,
					cells: [
						cellOf(jobs[0]!.file, noteOf(jobs[0]!)),
						cellOf(jobs[1]!.file, noteOf(jobs[1]!)),
						cellOf(baseFile(style), 'before'),
						cellOf(jobs[2]!.file, noteOf(jobs[2]!))
					]
				};
			})
		});
	}

	const arms = finalists();
	if (arms.length === 0) return;
	const two = roundTwo(arms, REFERENCES);
	for (const style of ROUND_TWO_STYLES) {
		const subjects = two.filter((j) => j.kind === 'subject' && j.style === style);
		await writeSheet(`2-style-${style}`, {
			title: `Round two, ${styleOf(style).en}`,
			columns: ['person', 'place', 'object'],
			rows: arms.flatMap((arm) => {
				const own = subjects.filter((j) => j.arm === arm);
				return [...new Set(own.map((j) => j.refs))].sort().map((refs) => ({
					label: `${arm.label}, ${refs === 0 ? 'words' : `${refs} ref`}`,
					cells: own.filter((j) => j.refs === refs).map((j) => cellOf(j.file, noteOf(j)))
				}));
			})
		});
	}
	const edits = two.filter(isEdit);
	const columns = edits.filter((j) => j.arm === arms[0]);
	const retouches: Sheet = {
		title: 'Round two, retouches',
		columns: [...columns.map((j) => j.case), `${MARKED.id} blended`],
		rows: [
			{
				label: 'before',
				cells: [...columns, columns.find((j) => j.kind === 'marked')!].map((j) =>
					cellOf(baseFile(j.style), styleOf(j.style).en)
				)
			},
			...arms.map((arm) => {
				const own = edits.filter((j) => j.arm === arm);
				const marked = own.find((j) => j.kind === 'marked')!;
				return {
					label: arm.label,
					cells: [
						...own.map((j) => cellOf(j.file, noteOf(j))),
						cellOf(marked.file.replace(/\.jpg$/, '-blended.jpg'), 'cut back to the face box')
					]
				};
			})
		]
	};
	await writeSheet('3-retouches', retouches);

	// The face is what a retouch must keep, and it is a few pixels of a whole picture.
	const styleOfColumn = [...columns, columns.find((j) => j.kind === 'marked')!].map((j) => j.style);
	for (const row of retouches.rows) {
		for (const [c, cell] of row.cells.entries()) {
			const boxes = boxesOf(styleOfColumn[c]!);
			cell.file = typeof cell.file === 'string' && boxes ? await crop(cell.file, boxes.face) : null;
		}
	}
	await writeSheet('4-retouch-faces', {
		...retouches,
		title: 'Round two, the faces of the retouches'
	});
}

interface Row {
	arm: string;
	pictures: number;
	style: number | null;
	text: number | null;
	usable: number | null;
	flawed: number | null;
	coherence: number | null;
	retouches: number;
	people: number | null;
	keptStyle: number | null;
	change: number | null;
	untouched: number | null;
	retouchUsable: number | null;
	outside: number | null;
	faceKept: number | null;
	drift: number | null;
	usd: number | null;
	seconds: number | null;
	failed: number;
}

const share = (flags: readonly boolean[]) => mean(flags.map((f) => (f ? 1 : 0)));

function verdicts<T>(file: string, schema: z.ZodType<T>): T[] {
	const done = readJson(file, verdictsSchema(schema));
	return done ? JUDGE_MODELS.flatMap((m) => (done[m] === undefined ? [] : [done[m]])) : [];
}

function rowOf(arm: string, jobs: readonly Job[]): Row {
	const made = jobs.filter((j) => existsSync(at(j.file)));
	const pictures = made
		.filter((j) => !isEdit(j))
		.map((j) => verdicts<PictureVerdict>(sidecar(j.file, 'judge'), pictureSchema))
		.filter((v) => v.length === JUDGE_MODELS.length);
	const edits = made.filter(isEdit);
	const retouched = edits
		.map((j) => verdicts<RetouchVerdict>(sidecar(j.file, 'judge'), retouchSchema))
		.filter((v) => v.length === JUDGE_MODELS.length);
	const metrics = edits.flatMap((j) => readJson(sidecar(j.file, 'metrics'), metricsSchema) ?? []);
	const coherent = subjectGroups(jobs).flatMap((g) =>
		verdicts<CoherenceVerdict>(coherenceFile(g[0]!), coherenceSchema)
	);
	const bills = made.flatMap((j) => readJson(sidecar(j.file, 'made'), madeSchema) ?? []);
	const grades = (list: readonly (readonly object[])[], key: string) =>
		mean(list.flatMap((v) => v.map((one) => Number(one[key as keyof typeof one]))));
	return {
		arm,
		pictures: pictures.length,
		style: grades(pictures, 'style'),
		text: grades(pictures, 'text'),
		usable: share(pictures.map(pictureUsable)),
		flawed: share([...pictures, ...retouched].map(confirmedFlaw)),
		coherence: mean(coherent.map((v) => v.oneHand)),
		retouches: retouched.length,
		people: grades(retouched, 'people'),
		keptStyle: grades(retouched, 'style'),
		change: grades(retouched, 'change'),
		untouched: grades(retouched, 'untouched'),
		retouchUsable: share(retouched.map(retouchUsable)),
		outside: median(metrics.flatMap((m) => m.outside ?? [])),
		faceKept: median(metrics.flatMap((m) => m.face ?? [])),
		drift: median(metrics.map((m) => m.drift)),
		usd: mean(bills.map((b) => b.costUsd)),
		seconds: median(bills.map((b) => b.seconds)),
		failed: jobs.filter((j) => !existsSync(at(j.file)) && existsSync(sidecar(j.file, 'error')))
			.length
	};
}

function table<T extends object>(rows: readonly T[]): string {
	if (rows.length === 0) return '_nothing yet_\n';
	const keys = Object.keys(rows[0]!) as (keyof T & string)[];
	const cell = (value: unknown) =>
		value === null
			? '-'
			: typeof value === 'number'
				? String(Math.round(value * 1000) / 1000)
				: String(value);
	return [
		`| ${keys.join(' | ')} |`,
		`| ${keys.map(() => '---').join(' | ')} |`,
		...rows.map((row) => `| ${keys.map((k) => cell(row[k])).join(' | ')} |`)
	]
		.join('\n')
		.concat('\n');
}

/** How often the two judges agree, per question, over everything they judged. */
function judgeAgreement(jobs: readonly Job[]) {
	const pairs = new Map<string, [number | boolean, number | boolean][]>();
	const take = (question: string, both: readonly Record<string, number | boolean>[]) => {
		const [first, second] = both;
		if (!first || !second) return;
		for (const key of Object.keys(first)) {
			const name = `${question}.${key}`;
			const list = pairs.get(name) ?? [];
			list.push([first[key]!, second[key]!]);
			pairs.set(name, list);
		}
	};
	for (const job of jobs) {
		if (isEdit(job)) take('retouch', verdicts(sidecar(job.file, 'judge'), retouchSchema));
		else take('picture', verdicts(sidecar(job.file, 'judge'), pictureSchema));
	}
	for (const group of subjectGroups(jobs)) {
		take('coherence', verdicts(coherenceFile(group[0]!), coherenceSchema));
	}
	return [...pairs].map(([question, list]) => ({ question, ...agreement(list) }));
}

function reportStage(money: Money): void {
	const one = roundOne(ARMS);
	const arms = finalists();
	const two = roundTwo(arms, REFERENCES);
	const report = {
		at: new Date().toISOString(),
		spentUsd: {
			gateway: money.study.spentUsd('gateway'),
			replicate: money.study.spentUsd('replicate')
		},
		roundOne: ARMS.map((arm) =>
			rowOf(
				arm.id,
				one.filter((j) => j.arm === arm)
			)
		),
		roundTwo: arms.map((arm) =>
			rowOf(
				arm.id,
				two.filter((j) => j.arm === arm && j.refs === 0)
			)
		),
		references: REFERENCES.flatMap(({ refs, styles, arms: referenced }) =>
			arms
				.filter((arm) => referenced.includes(arm.id))
				.flatMap((arm) =>
					[0, refs].map((condition) =>
						rowOf(
							`${arm.id}, ${condition === 0 ? 'words' : `${condition} ref`}, on the ${styles.length} styles with ${refs}`,
							two.filter(
								(j) =>
									j.arm === arm &&
									j.kind === 'subject' &&
									j.refs === condition &&
									styles.includes(j.style)
							)
						)
					)
				)
		),
		agreement: judgeAgreement(allJobs())
	};
	writeJson(at('results.json'), report);
	const text = [
		`# Image models, ${report.at.slice(0, 10)}`,
		`Spent: gateway ${report.spentUsd.gateway.toFixed(3)} USD, Replicate ${report.spentUsd.replicate.toFixed(3)} USD.`,
		'## Round one',
		table(report.roundOne),
		'## Round two, words alone',
		table(report.roundTwo),
		'## Words against words and reference pictures',
		table(report.references),
		'## Agreement of the two judges',
		table(report.agreement)
	].join('\n\n');
	writeFileSync(at('results.md'), text);
	console.log(text);
}

function planStage(): void {
	let total = 0;
	const jobs = [
		...referenceJobs(ROUND_TWO_STYLES, ['anchor']),
		...referenceJobs([...new Set(REFERENCES.flatMap((r) => r.styles))], [1, 2, 3]),
		...baseJobs(ROUND_TWO_STYLES),
		...allJobs()
	];
	const by = new Map<string, { n: number; usd: number }>();
	for (const job of jobs) {
		if (existsSync(at(job.file))) continue;
		const usd = job.arm.usd + job.arm.usdPerInput * job.inputs.length;
		const entry = by.get(job.arm.id) ?? { n: 0, usd: 0 };
		by.set(job.arm.id, { n: entry.n + 1, usd: entry.usd + usd });
		total += usd;
	}
	for (const [arm, { n, usd }] of by) console.log(`${arm}: ${n} pictures, ${usd.toFixed(3)} USD`);
	console.log(
		`missing: about ${total.toFixed(2)} USD at list price, judges aside (largest reservation ${Math.max(0, ...jobs.map((j) => reservation(j.arm, j.inputs.length))).toFixed(3)})`
	);
}

const command = positionals[0] ?? 'all';
const stages: Record<string, ((money: Money) => Promise<void> | void)[]> = {
	all: [
		refsStage,
		(m) => execute(m, roundOne(ARMS)),
		twoStage,
		examplesStage,
		judgeStage,
		sheetsStage,
		reportStage
	],
	refs: [refsStage, sheetsStage],
	one: [(m) => execute(m, roundOne(ARMS)), judgeStage, sheetsStage, reportStage],
	two: [twoStage, judgeStage, sheetsStage, reportStage],
	examples: [examplesStage],
	judge: [judgeStage, reportStage],
	sheets: [sheetsStage],
	report: [reportStage]
};

if (command === 'plan') planStage();
else {
	const steps = stages[command];
	if (!steps)
		throw new Error(`no stage "${command}": ${['plan', ...Object.keys(stages)].join(', ')}`);
	const money = openMoney();
	for (const step of steps) await step(money);
	console.log(
		`study spent ${money.study.spentUsd().toFixed(3)} USD (gateway ${money.study.spentUsd('gateway').toFixed(3)}, Replicate ${money.study.spentUsd('replicate').toFixed(3)})`
	);
	if (stopped.size > 0) process.exitCode = 2;
}
