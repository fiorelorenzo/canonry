/**
 * A Kanka campaign export, as Kanka's own export code writes it (`app/Services/Campaign/
 * ExportService.php` in owlchester/kanka): a zip of `campaign.json`, `settings/`, `gallery/` and
 * one JSON object per entry under the folder of its module (`characters/<slug>_<id>.json`, older
 * `characters/<slug>.json`). Every shape since 2018 nests the generic part under `entity`; the
 * rest moved over time (posts were `notes` and, with relations and attributes, sat beside the
 * record rather than under `entity`; the kind was `entity.type`, now `entity.type_id`). No
 * version ever wrote one file holding an array of entries.
 *
 * What is read here is decided by code, not by a model: HTML becomes text, `[entity:12]`
 * mentions become the names they point at, locations, memberships, families and relations become
 * lines that say so, and whatever Kanka hides from players (private entries, private or
 * admin-only posts, relations, attributes and traits) is kept apart from the rest.
 */

/** The six kinds an import proposes, per Kanka module (`playbooks/kanka.md`). A module not
 * listed here (notes, races, creatures, maps, custom ones) is never proposed on its own. */
export const KANKA_KIND: Readonly<Record<string, string>> = {
	character: 'character',
	location: 'place',
	organisation: 'faction',
	family: 'faction',
	item: 'item',
	event: 'event',
	journal: 'session',
	quest: 'event'
};

/** Kanka's `entity.type_id`, per its `EntityTypeCode`. */
const MODULE_OF_TYPE_ID: Readonly<Record<number, string>> = {
	1: 'character',
	2: 'family',
	3: 'location',
	4: 'organisation',
	5: 'item',
	6: 'note',
	7: 'event',
	8: 'calendar',
	9: 'race',
	10: 'quest',
	11: 'journal',
	12: 'tag',
	13: 'dice_roll',
	14: 'conversation',
	15: 'attribute_template',
	16: 'ability',
	17: 'map',
	18: 'timeline',
	19: 'bookmark',
	20: 'creature',
	21: 'whiteboard'
};

const MODULE_OF_FOLDER: Readonly<Record<string, string>> = {
	characters: 'character',
	families: 'family',
	locations: 'location',
	organisations: 'organisation',
	items: 'item',
	notes: 'note',
	events: 'event',
	calendars: 'calendar',
	races: 'race',
	quests: 'quest',
	journals: 'journal',
	tags: 'tag',
	abilities: 'ability',
	creatures: 'creature',
	maps: 'map',
	timelines: 'timeline',
	conversations: 'conversation',
	dice_rolls: 'dice_roll',
	attribute_templates: 'attribute_template'
};
const MODULES = new Set(Object.values(MODULE_OF_FOLDER));

type Json = Record<string, unknown>;

/** Far past any real name, which mentions and facts repeat line after line. */
const MAX_NAME_CHARS = 500;
/** What references may put into the entries of one export, in all. A reference is a few bytes
 * and what it stands for need not be. */
const MAX_REFERENCED_CHARS = 16 * 1024 * 1024;

interface Entry {
	path: string;
	entityId: number;
	/** The id of the module's own record, which `location_id` and its likes name. */
	childId: number | null;
	module: string;
	name: string;
	isPrivate: boolean;
	record: Json;
	entity: Json;
}

/** Something the export says an entry is tied to. `target` is another entry of the export. */
export interface KankaFact {
	label: string;
	target: { name: string; module: string };
	/** Hidden from players: its own flag, or its target's. */
	private: boolean;
	/** What the tie is called beside its target: a role in an organisation. */
	note?: string;
}

export interface KankaDocument {
	path: string;
	/** What re-imports know the entry by: its id, which survives a rename of its file. */
	externalId: string;
	name: string;
	module: string;
	/** The Canonry kind it is proposed as, or null for a module that is not. */
	kind: string | null;
	/** The whole entry is hidden from players. */
	isPrivate: boolean;
	/** What a reader is given: facts, text and posts. Nothing hidden from players, unless the
	 * whole entry is, when everything is here. */
	text: string;
	/** The same with mentions written `[[Name]]`, for an entry that is stored as read. */
	linkedText: string;
	/** The parts hidden from players of an entry that is not, for a GM note. */
	gmText: string;
	gmLinkedText: string;
	/** The entry's own words and posts, without the facts, for language detection. */
	prose: string;
	facts: KankaFact[];
	/** A picture of the entry that is in the export. */
	image: string | null;
	/** Nothing but a name: not worth a document of its own. */
	empty: boolean;
}

const isObject = (value: unknown): value is Json =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
/** The first of these keys that holds a list: Kanka writes some twice, in two spellings. */
const listOf = (from: Json[], ...keys: string[]): Json[] => {
	for (const holder of from) {
		for (const key of keys) {
			const found = objects(holder[key]);
			if (found.length > 0) return found;
		}
	}
	return [];
};
const text = (value: unknown): string =>
	typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
const id = (value: unknown): number | null => {
	const number = typeof value === 'string' ? Number(value) : value;
	return typeof number === 'number' && Number.isInteger(number) && number > 0 ? number : null;
};
const flag = (value: unknown): boolean => value === true || value === 1 || value === '1';

/** Kanka's own visibility: `is_private`, the `visibility_id` whose 1 is "everyone", or the
 * `visibility` string of older exports whose "all" is. */
function hidden(row: Json): boolean {
	if (flag(row.is_private)) return true;
	const level = id(row.visibility_id);
	if (level !== null) return level !== 1;
	return typeof row.visibility === 'string' && row.visibility !== '' && row.visibility !== 'all';
}

/** The words a mention was written with, after its id: `[entity:12|the captain]`. */
const ownWords = (options: string) =>
	options
		.split('|')
		.slice(1)
		.find((option) => option && !option.includes(':'));

const memberships = (holders: Json[]) =>
	listOf(holders, 'organisationMemberships', 'organisation_memberships');

/** One entry's record, or null for any other JSON (`campaign.json`, `settings/`, `gallery/`). */
function readRecord(path: string, content: string): Entry | null {
	let record: unknown;
	try {
		record = JSON.parse(content);
	} catch {
		return null;
	}
	if (!isObject(record) || !isObject(record.entity)) return null;
	const entity = record.entity;
	const entityId = id(entity.id);
	const name = (text(entity.name) || text(record.name)).slice(0, MAX_NAME_CHARS);
	// `type_id` or `type` tells an exported entity apart from any object that holds one.
	if (entityId === null || !name || !('type_id' in entity || 'type' in entity)) return null;
	const folders = path.split('/').slice(0, -1);
	const folder = folders.map((part) => MODULE_OF_FOLDER[part]).find((found) => found);
	const module =
		MODULE_OF_TYPE_ID[id(entity.type_id) ?? 0] ??
		folder ??
		(MODULES.has(text(entity.type)) ? text(entity.type) : 'custom');
	return {
		path,
		entityId,
		childId: record === entity ? null : (id(record.id) ?? id(entity.entity_id)),
		module,
		name,
		isPrivate: flag(entity.is_private) || flag(record.is_private),
		record,
		entity
	};
}

/** What is asked of an export once it has been read. */
export interface KankaIndex {
	document(path: string): KankaDocument | null;
	/** The files that are an entry worth reading on its own, in path order. */
	documentPaths(): string[];
	/** Whether any entry of the export by this name is hidden: two entries may share one, and
	 * the hidden one wins. Undefined when none goes by it. */
	isPrivateName(name: string): boolean | undefined;
}

const worthReading = (documents: Iterable<KankaDocument>): string[] =>
	Array.from(documents)
		.filter((document) => document.kind !== null && !document.empty)
		.map((document) => document.path)
		.sort();

function privateByName(
	entries: Iterable<{ name: string; isPrivate: boolean }>,
	name: string
): boolean | undefined {
	const wanted = name.trim().toLowerCase();
	let found: boolean | undefined;
	for (const entry of entries) {
		if (entry.name.toLowerCase() !== wanted) continue;
		if (entry.isPrivate) return true;
		found = false;
	}
	return found;
}

/** An export rebuilt from the documents another process read (`reader-process.ts`): no file is
 * parsed again. */
export function kankaIndex(documents: readonly KankaDocument[]): KankaIndex {
	const byPath = new Map(documents.map((document) => [document.path, document]));
	return {
		document: (path) => byPath.get(path) ?? null,
		documentPaths: () => worthReading(byPath.values()),
		isPrivateName: (name) => privateByName(byPath.values(), name)
	};
}

export class KankaExport implements KankaIndex {
	private readonly byPath = new Map<string, Entry>();
	private readonly byEntity = new Map<number, Entry>();
	private readonly byChild = new Map<string, Entry>();
	private readonly read = new Map<string, KankaDocument>();
	private readonly files: ReadonlySet<string>;
	// Looked up once per row or reference, so each is indexed rather than searched again.
	private posts: Map<number, { entry: Entry; post: Json }> | undefined;
	private readonly membershipsOf = new Map<Entry, ReadonlySet<string>>();
	private readonly tiesOf = new Map<Entry, ReadonlySet<string>>();
	private referenceRoom = MAX_REFERENCED_CHARS;

	private constructor(entries: Entry[], files: Iterable<string>) {
		this.files = new Set(files);
		for (const entry of entries) {
			this.byPath.set(entry.path, entry);
			this.byEntity.set(entry.entityId, entry);
			if (entry.childId !== null) this.byChild.set(`${entry.module}:${entry.childId}`, entry);
		}
	}

	/** Reads every entry of an upload, or null when none of its files is one. */
	static from(
		files: Iterable<string>,
		readText: (path: string) => string | null
	): KankaExport | null {
		const steps = KankaExport.reading(files, readText);
		let step = steps.next();
		while (!step.done) step = steps.next();
		return step.value;
	}

	/** `from`, one file a step, for a caller that lets others run in between. */
	static *reading(
		files: Iterable<string>,
		readText: (path: string) => string | null
	): Generator<void, KankaExport | null> {
		const paths = [...files];
		const entries: Entry[] = [];
		for (const path of paths) {
			if (!path.toLowerCase().endsWith('.json') || path.startsWith('__MACOSX/')) continue;
			const content = readText(path);
			const entry = content === null ? null : readRecord(path, content);
			if (entry) entries.push(entry);
			yield;
		}
		return entries.length > 0 ? new KankaExport(entries, paths) : null;
	}

	/** Every entry's document, one a step: each is made once and kept. */
	*rendering(): Generator<void> {
		for (const path of this.byPath.keys()) {
			this.document(path);
			yield;
		}
	}

	documentPaths(): string[] {
		return worthReading(this.documents());
	}

	/** Every entry's document, in the order of the export. */
	documents(): KankaDocument[] {
		return Array.from(this.byPath.keys(), (path) => this.document(path)!);
	}

	isPrivateName(name: string): boolean | undefined {
		return privateByName(this.byPath.values(), name);
	}

	document(path: string): KankaDocument | null {
		const entry = this.byPath.get(path);
		if (!entry) return null;
		let found = this.read.get(path);
		if (!found) {
			found = this.render(entry);
			this.read.set(path, found);
		}
		return found;
	}

	private render(entry: Entry): KankaDocument {
		const { record, entity, module } = entry;
		const holders = [entity, record];
		const attributes = listOf(holders, 'entityAttributes', 'attributes', 'entity_attributes');
		const attributesHidden = flag(entity.is_attributes_private);
		const attributeHidden = (row: Json) => attributesHidden || hidden(row) || flag(row.is_hidden);
		/** Attributes by id, and those players may see: what a reference to one may print. */
		const attributeValue = new Map<number, { value: string; hidden: boolean }>(
			attributes.flatMap((row) => {
				const key = id(row.id);
				return key === null
					? []
					: [[key, { value: text(row.value), hidden: attributeHidden(row) }] as const];
			})
		);
		// `secret` says the words go where players cannot see them, so they may name what is
		// hidden; elsewhere a hidden attribute or post stands for nothing.
		const words = (html: unknown, linked: boolean, secret = entry.isPrivate) =>
			htmlToText(text(html))
				.replace(/\{attribute:(\d{1,12})\}/g, (_, key) => {
					const found = attributeValue.get(Number(key));
					return found && (secret || !found.hidden) ? this.referenced(found.value) : '';
				})
				.replace(
					/\[([a-z0-9_-]{1,64}):(\d{1,12})([^\[\]]{0,400})\]/gi,
					(_, type: string, target: string, options: string) =>
						this.referenced(
							type.toLowerCase() === 'post'
								? this.post(Number(target), options, secret)
								: this.mention(Number(target), options, linked)
						)
				);

		const facts = this.facts(entry);
		const image = this.imageOf(entry);
		// An entry hidden whole has nothing left to keep apart.
		const apart = (isHidden: boolean) => isHidden && !entry.isPrivate;

		const heading: string[] = [`Name: ${entry.name}`];
		const subtype = text(record.type) || text(entity.type);
		heading.push(
			`Kind: ${module}${subtype && !MODULES.has(subtype.toLowerCase()) ? ` (${subtype})` : ''}`
		);
		for (const [label, value] of [
			['Title', record.title],
			['Age', record.age],
			['Sex', record.sex],
			['Pronouns', record.pronouns],
			['Date', record.date],
			['Price', record.price]
		] as const) {
			if (text(value)) heading.push(`${label}: ${text(value)}`);
		}
		for (const [field, word] of [
			['is_dead', 'dead'],
			['is_extinct', 'extinct'],
			['is_defunct', 'defunct'],
			['is_destroyed', 'destroyed']
		] as const) {
			if (flag(record[field])) heading.push(`Status: ${word}`);
		}

		const factLine = (fact: KankaFact, linked: boolean) =>
			`${fact.label}: ${linked && KANKA_KIND[fact.target.module] ? `[[${fact.target.name}]]` : fact.target.name}` +
			` (${fact.target.module}${fact.note ? `, ${fact.note}` : ''})`;

		/** The lines and the passages of the entry, those players may not see apart. */
		const blocks = (linked: boolean) => {
			const open = { lines: [...heading], passages: [] as string[] };
			const gm = { lines: [] as string[], passages: [] as string[] };
			const into = (isHidden: boolean) => (apart(isHidden) ? gm : open);
			// For the model's `image_store`; an entry stored as read has no use for a path.
			if (image && !linked) open.lines.push(`Image: ${image}`);
			for (const fact of facts) into(fact.private).lines.push(factLine(fact, linked));
			for (const row of attributes) {
				const name = text(row.name).replace(/^_+/, '');
				const isHidden = attributeHidden(row);
				const value = words(row.value, linked, entry.isPrivate || isHidden);
				if (!name || !value) continue;
				into(isHidden).lines.push(`${name}: ${value}`);
			}
			const personalityHidden =
				record.is_personality_visible !== undefined && !flag(record.is_personality_visible);
			for (const row of listOf(holders, 'characterTraits', 'character_traits')) {
				// Kanka's `section_id`: 1 is appearance, 2 personality.
				const isHidden = hidden(row) || (personalityHidden && id(row.section_id) === 2);
				const value = words(row.entry, linked, entry.isPrivate || isHidden);
				if (!text(row.name) || !value) continue;
				into(isHidden).lines.push(`${text(row.name)}: ${value}`);
			}
			const body = words(entity.entry, linked) || words(record.entry, linked);
			if (body) open.passages.push(body);
			for (const post of posts) {
				const content = words(post.entry, linked, entry.isPrivate || hidden(post));
				if (content) into(hidden(post)).passages.push(`${text(post.name) || 'Note'}:\n${content}`);
			}
			const join = ({ lines, passages }: typeof open) =>
				[lines.join('\n'), ...passages].filter(Boolean).join('\n\n');
			return { open: join(open), gm: join(gm), more: open.lines.length + open.passages.length };
		};
		const posts = listOf(holders, 'posts', 'notes').sort(
			(a, b) => (id(a.position) ?? 0) - (id(b.position) ?? 0)
		);
		const plain = blocks(false);
		const linked = blocks(true);
		const prose = [
			words(entity.entry, false) || words(record.entry, false),
			...posts.map((post) => words(post.entry, false, entry.isPrivate || hidden(post)))
		]
			.filter(Boolean)
			.join('\n\n');

		return {
			path: entry.path,
			externalId: `entity:${entry.entityId}`,
			name: entry.name,
			module,
			kind: KANKA_KIND[module] ?? null,
			isPrivate: entry.isPrivate,
			text: plain.open,
			linkedText: linked.open,
			gmText: plain.gm,
			gmLinkedText: linked.gm,
			prose,
			facts,
			image,
			// Its name and Kind and nothing else.
			empty: !prose && !plain.gm && plain.more === (image ? 3 : 2)
		};
	}

	private referenced(value: string): string {
		if (value.length > this.referenceRoom) return '';
		this.referenceRoom -= value.length;
		return value;
	}

	/** A `[post:id]` reference: its own words, else the post's title where the post may be
	 * named. */
	private post(target: number, options: string, secret: boolean): string {
		const own = ownWords(options);
		if (own) return own;
		if (!this.posts) {
			this.posts = new Map();
			for (const entry of this.byPath.values()) {
				for (const post of listOf([entry.entity, entry.record], 'posts', 'notes')) {
					const key = id(post.id);
					if (key !== null && !this.posts.has(key)) this.posts.set(key, { entry, post });
				}
			}
		}
		const found = this.posts.get(target);
		if (!found) return '(unknown)';
		return secret || (!found.entry.isPrivate && !hidden(found.post))
			? text(found.post.name) || '(unknown)'
			: '(unknown)';
	}

	/** A mention's own words when it has them, else the name of what it points at. */
	private mention(target: number, options: string, linked: boolean): string {
		const own = ownWords(options);
		const entry = this.byEntity.get(target);
		if (!entry) return own ?? '(unknown)';
		if (!linked || !KANKA_KIND[entry.module]) return own ?? entry.name;
		return own && own !== entry.name ? `${own} ([[${entry.name}]])` : `[[${entry.name}]]`;
	}

	private facts(entry: Entry): KankaFact[] {
		const { record, entity, module } = entry;
		const holders = [entity, record];
		const found: KankaFact[] = [];
		const seen = new Set<string>();
		const add = (label: string, target: Entry | undefined, row?: Json, note?: string) => {
			if (!target || target === entry) return;
			const key = `${label}\n${target.entityId}`;
			if (seen.has(key)) return;
			seen.add(key);
			found.push({
				label,
				target: { name: target.name, module: target.module },
				private: (row !== undefined && hidden(row)) || target.isPrivate,
				...(note ? { note } : {})
			});
		};
		const child = (targetModule: string, value: unknown) =>
			this.byChild.get(`${targetModule}:${id(value) ?? 0}`);
		const any = (value: unknown) => this.byEntity.get(id(value) ?? 0);

		// The parent: `entity.parent_id` today, the module's own column before it.
		const ownParent =
			module === 'location'
				? (record.parent_location_id ?? record.location_id)
				: record[`${module}_id`];
		add('Part of', any(entity.parent_id) ?? child(module, ownParent));
		if (module !== 'location') {
			add('Located in', child('location', record.location_id));
			for (const row of listOf(holders, 'entityLocations', 'pivotLocations', 'locations')) {
				add('Located in', child('location', row.location_id), row);
			}
		}

		for (const row of memberships(holders)) {
			add('Member of', child('organisation', row.organisation_id), row, text(row.role));
		}
		for (const [targetModule, label, keys] of [
			['family', 'Family', ['characterFamilies', 'character_families']],
			['race', 'Race', ['characterRaces', 'character_races']]
		] as const) {
			for (const row of listOf(holders, ...keys)) {
				add(label, child(targetModule, row[`${targetModule}_id`]), row);
			}
			if (module === 'character') add(label, child(targetModule, record[`${targetModule}_id`]));
		}
		if (module === 'organisation' || module === 'family') {
			for (const row of listOf(holders, 'members', 'pivotMembers')) {
				const member = child('character', row.character_id);
				// Said by the member's own entry too: listed here, and related from there, so one
				// membership is not asked about twice.
				const theirs = member && this.saysMemberOf(member, entry);
				add(theirs ? 'Includes' : 'Has member', member, row, text(row.role));
			}
		}
		if (module === 'item') {
			add('Held by', child('character', record.character_id));
			for (const row of listOf(holders, 'itemCreators', 'item_creators')) {
				add('Made by', any(row.creator_id), row);
			}
		}
		if (module === 'journal') add('Written by', any(record.author_id));
		if (module === 'quest') {
			add('Instigated by', any(record.instigator_id));
			for (const row of listOf(holders, 'elements'))
				add('Involves', any(row.entity_id), row, text(row.role));
		}
		if (module === 'event') {
			for (const row of listOf(holders, 'participants')) add('Involves', any(row.entity_id), row);
		}
		for (const row of listOf(holders, 'relationships')) {
			const label = text(row.relation);
			const target = any(row.target_id);
			// Kanka's mirrored ties are two rows, one on each entry; the same words both ways are
			// one tie, said by the older row's entry.
			const mirror = id(row.mirror_id);
			const saidThere =
				target &&
				mirror !== null &&
				mirror < (id(row.id) ?? 0) &&
				this.ties(target).has(`${mirror}\n${label}`);
			if (label && !saidThere) add(label, target, row);
		}
		return found;
	}

	/** The ties an entry says openly, as `id` and words. */
	private ties(entry: Entry): ReadonlySet<string> {
		let found = this.tiesOf.get(entry);
		if (!found) {
			found = new Set(
				listOf([entry.entity, entry.record], 'relationships')
					.filter((row) => !hidden(row))
					.map((row) => `${id(row.id)}\n${text(row.relation)}`)
			);
			this.tiesOf.set(entry, found);
		}
		return found;
	}

	/** Whether a character's own record names this organisation or family. */
	private saysMemberOf(member: Entry, group: Entry): boolean {
		let found = this.membershipsOf.get(member);
		if (!found) {
			const holders = [member.entity, member.record];
			found = new Set([
				...memberships(holders).map((row) => `organisation:${id(row.organisation_id)}`),
				`family:${id(member.record.family_id)}`,
				...listOf(holders, 'characterFamilies', 'character_families').map(
					(row) => `family:${id(row.family_id)}`
				)
			]);
			this.membershipsOf.set(member, found);
		}
		const kind = group.module === 'organisation' ? 'organisation' : 'family';
		return found.has(`${kind}:${group.childId}`);
	}

	/** The entry's own picture, where the export holds it: a file at its stored path, or the
	 * gallery's copy of it. */
	private imageOf(entry: Entry): string | null {
		for (const value of [entry.entity.image_path, entry.record.image]) {
			const path = text(value);
			if (path && this.files.has(path)) return path;
		}
		const uuid = text(entry.entity.image_uuid);
		if (!uuid) return null;
		for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'gif']) {
			const path = `gallery/${uuid}.${extension}`;
			if (this.files.has(path)) return path;
		}
		return null;
	}
}

const NAMED_ENTITIES: Record<string, string> = {
	nbsp: ' ',
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	agrave: 'à',
	egrave: 'è',
	eacute: 'é',
	igrave: 'ì',
	ograve: 'ò',
	ugrave: 'ù',
	Agrave: 'À',
	Egrave: 'È',
	Eacute: 'É',
	lsquo: '‘',
	rsquo: '’',
	ldquo: '“',
	rdquo: '”',
	laquo: '«',
	raquo: '»',
	hellip: '…',
	ndash: '–',
	mdash: '—',
	deg: '°',
	times: '×'
};

/** The words of an editor's HTML: paragraphs, headings, lists and table rows kept apart, every
 * tag dropped. */
export function htmlToText(html: string): string {
	// Every pattern here is linear in the text: an export is untrusted, and one that backtracks
	// lets a file of spaces or angle brackets hold the server.
	return html
		.replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)|<!--[\s\S]*?(?:-->|$)/gi, '')
		.replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run))
		.replace(/<li\b[^<>]*>/gi, '\n- ')
		.replace(/<\/(td|th)>\s*(?=<(td|th)\b)/gi, ' | ')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(
			/<\/?(p|div|h[1-6]|ul|ol|table|tr|blockquote|section|article|hr|figure)\b[^<>]*>/gi,
			'\n'
		)
		.replace(/<[^<>]*>/g, '')
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
			if (name[0] !== '#') return NAMED_ENTITIES[name] ?? whole;
			const code =
				name[1] === 'x' || name[1] === 'X'
					? Number.parseInt(name.slice(2), 16)
					: Number.parseInt(name.slice(1), 10);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		})
		.replace(/[ \t\u00a0]+/g, ' ')
		.replace(/ ?\n ?/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
