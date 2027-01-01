/**
 * What an import job does with the pictures of its upload (LOR-2259): stores the ones a page
 * shows and puts them on that page's card, where accepting the card attaches them, and keeps for
 * the import's result what became of every other one. No model has a part in it.
 */
import type { CardPicture } from '@canonry/db';
import { sourcePrivacy, splitHidden } from './hidden.js';
import {
	ImageDecodeError,
	ImageDimensionsTooLargeError,
	ImageTooLargeError,
	UnsupportedImageFormatError,
	type ImageStore
} from './images.js';
import {
	pictureFiles,
	pictureOwner,
	picturesShown,
	uploadInventory,
	type PictureDrop,
	type PictureFiles,
	type PictureRef,
	type PictureWhy,
	type UploadInventory
} from './pictures.js';
import { UploadReaderError } from './reader-process.js';
import type { SourceReader } from './sources.js';

/** What became of a picture. `assetId` is null when the entry had it already. */
export type PictureFate = { entry: string; assetId: string | null } | { why: PictureWhy };

export interface JobPictures {
	inventory: UploadInventory;
	files: PictureFiles;
	/** Stored by this run, by path, so that a picture two pages show, or one written again, is
	 * stored once. */
	stored: Map<string, string>;
}

export async function jobPictures(
	sources: SourceReader,
	playbookId: string,
	documents: readonly { sourcePath: string }[]
): Promise<JobPictures> {
	const inventory = await uploadInventory(sources, playbookId, documents);
	return { inventory, files: pictureFiles(inventory.pictures), stored: new Map() };
}

/** The pictures one page shows, what it keeps from players marked: all of them on a page kept
 * whole for the GM (`sourcePrivacy`, guardrail 6). */
export async function picturesOfPage(
	sources: SourceReader,
	pictures: JobPictures,
	path: string
): Promise<PictureRef[]> {
	if (/\.pdf$/i.test(path)) return [];
	let content: string;
	try {
		content = (await sources.read(path)).content;
	} catch (error) {
		if (error instanceof UploadReaderError) throw error;
		return [];
	}
	const record = sources.kanka?.()?.document(path) ?? null;
	const { whole } = sourcePrivacy(record, path, content);
	const shown = /\.docx$/i.test(path)
		? pictures.inventory.pictures
				.filter((file) => file.startsWith(`${path}/`))
				.map((file) => ({ path: file, hidden: false }))
		: picturesShown({
				path,
				content,
				open: splitHidden(path, content).open,
				files: pictures.files,
				own: record?.image
			});
	return whole ? shown.map((ref) => ({ ...ref, hidden: true })) : shown;
}

/** An entry a page proposed, as a picture of the page can belong to it. */
export interface PictureSlot {
	name: string;
	names: string[];
	ofPage: boolean;
	/** The plan's candidate for it, the card it was folded into, or the entry it already is. */
	target: { candidate?: number; card?: string; entity?: string } | null;
}

export interface PlacedPictures {
	fates: Record<string, PictureFate>;
	/** By index in the plan's candidates. */
	candidates: Map<number, CardPicture[]>;
	/** By the id of a card already waiting. */
	cards: Map<string, CardPicture[]>;
}

const noPictures = (): PlacedPictures => ({ fates: {}, candidates: new Map(), cards: new Map() });

function push<Key>(map: Map<Key, CardPicture[]>, key: Key, picture: CardPicture): void {
	const list = map.get(key);
	if (list) list.push(picture);
	else map.set(key, [picture]);
}

/** Stores one picture, or says why it is not stored. */
async function keep(
	sources: SourceReader,
	images: ImageStore,
	ref: PictureRef,
	base64: { mimeType: string; base64: string }
): Promise<{ assetId: string } | { why: PictureWhy }> {
	try {
		return await images.store({
			sourcePath: ref.path,
			mimeType: base64.mimeType,
			base64: base64.base64,
			gmOnly: ref.hidden
		});
	} catch (error) {
		if (error instanceof UnsupportedImageFormatError) return { why: 'format' };
		if (error instanceof ImageTooLargeError || error instanceof ImageDimensionsTooLargeError) {
			return { why: 'too_large' };
		}
		if (error instanceof ImageDecodeError) return { why: 'damaged' };
		throw error;
	}
}

/**
 * Puts the pictures a page shows on the cards of its entries. `known` is what the job had settled
 * of them before this page, and one already on a card stays there.
 */
export async function placePictures(input: {
	sources: SourceReader;
	images: ImageStore;
	pictures: JobPictures;
	path: string;
	slots: PictureSlot[];
	known: Readonly<Record<string, PictureFate>>;
}): Promise<PlacedPictures> {
	const { sources, images, pictures, slots, known } = input;
	const placed = noPictures();
	for (const ref of await picturesOfPage(sources, pictures, input.path)) {
		const before = known[ref.path];
		if (before && 'entry' in before) continue;
		if (ref.why) {
			placed.fates[ref.path] = { why: ref.why };
			continue;
		}
		const at = pictureOwner(ref.path, slots);
		const slot = at === null ? null : slots[at]!;
		if (!slot?.target) {
			placed.fates[ref.path] = { why: slot || slots.length === 0 ? 'no_entry' : 'unclear' };
			continue;
		}
		const { candidate, card, entity } = slot.target;
		let file: { mimeType: string; base64: string };
		try {
			file = await sources.readBinary(ref.path);
		} catch (error) {
			if (error instanceof ImageTooLargeError) {
				placed.fates[ref.path] = { why: 'too_large' };
				continue;
			}
			if (error instanceof UploadReaderError) throw error;
			placed.fates[ref.path] = { why: 'damaged' };
			continue;
		}
		if (entity !== undefined && (await images.holds({ entityId: entity }, file.base64))) {
			placed.fates[ref.path] = { entry: slot.name, assetId: null };
			continue;
		}
		// An earlier import's card that waits holds it: nothing is stored twice.
		const waiting =
			card === undefined ? null : await images.holds({ proposalId: card }, file.base64);
		if (waiting !== null) {
			// The page may have been kept for the GM since; one it opens again stays hidden.
			if (ref.hidden) await images.hide(waiting);
			placed.fates[ref.path] = { entry: slot.name, assetId: waiting };
			continue;
		}
		// A picture alone files no card for an entry the page has nothing else to say of.
		if (candidate === undefined && card === undefined) {
			placed.fates[ref.path] = { why: 'entry_exists' };
			continue;
		}
		let assetId = pictures.stored.get(ref.path);
		if (assetId === undefined) {
			const kept = await keep(sources, images, ref, file);
			if ('why' in kept) {
				placed.fates[ref.path] = kept;
				continue;
			}
			assetId = kept.assetId;
			pictures.stored.set(ref.path, assetId);
		}
		const picture = { assetId, path: ref.path };
		if (candidate !== undefined) push(placed.candidates, candidate, picture);
		else push(placed.cards, card!, picture);
		placed.fates[ref.path] = { entry: slot.name, assetId };
	}
	return placed;
}

/** Adds what a page settled to what the job knows: a picture on a card stays on it, whatever
 * another page says of it. */
export function recordFates(
	into: Record<string, PictureFate>,
	fates: Readonly<Record<string, PictureFate>>
): void {
	for (const [path, fate] of Object.entries(fates)) {
		const before = into[path];
		if (!before || !('entry' in before) || 'entry' in fate) into[path] = fate;
	}
}

/** How a document of the job stands, as the account of its pictures reads it. */
export type PageStanding = 'read' | 'not_read' | 'unchanged' | 'rules_page';

/**
 * Why each picture no card took is not in the world: every file of the upload that is a picture,
 * and every one a page asked for and the upload lacks. A page unchanged since an earlier import
 * had its pictures then.
 */
export async function unplacedPictures(input: {
	sources: SourceReader;
	pictures: JobPictures;
	documents: readonly { id: string; sourcePath: string }[];
	standing: (documentId: string) => PageStanding;
	fates: Readonly<Record<string, PictureFate>>;
}): Promise<Record<string, PictureWhy>> {
	const { sources, pictures, fates } = input;
	const unplaced: Record<string, PictureWhy> = {};
	const settledBefore = new Set<string>();
	for (const document of input.documents) {
		const standing = input.standing(document.id);
		for (const ref of await picturesOfPage(sources, pictures, document.sourcePath)) {
			if (standing === 'unchanged') settledBefore.add(ref.path);
			else if (!(ref.path in fates)) {
				unplaced[ref.path] ??= ref.why ?? (standing === 'read' ? 'no_entry' : standing);
			}
		}
	}
	for (const path of pictures.inventory.pictures) {
		if (!(path in fates) && !settledBefore.has(path)) unplaced[path] ??= 'unshown';
	}
	for (const { path, why } of pictures.inventory.inside) unplaced[path] = why;
	for (const path of settledBefore) delete unplaced[path];
	return unplaced;
}

export interface ImportPictureReport {
	kept: { path: string; entry: string }[];
	dropped: PictureDrop[];
}

export function pictureReport(
	fates: Readonly<Record<string, PictureFate>>,
	unplaced: Readonly<Record<string, PictureWhy>>
): ImportPictureReport {
	const kept: ImportPictureReport['kept'] = [];
	const dropped = new Map<string, PictureWhy>(Object.entries(unplaced));
	for (const [path, fate] of Object.entries(fates)) {
		if ('entry' in fate) {
			kept.push({ path, entry: fate.entry });
			dropped.delete(path);
		} else dropped.set(path, fate.why);
	}
	const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);
	return {
		kept: kept.sort(byPath),
		dropped: [...dropped].map(([path, why]) => ({ path, why })).sort(byPath)
	};
}
