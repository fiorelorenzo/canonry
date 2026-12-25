/**
 * What reading one upload may cost, all of its files together (LOR-1971). A bound per file
 * does not hold an archive of thousands of files that are each inside it, so the reader of an
 * upload holds one budget and every format spends from it.
 */
const ALLOWANCE = {
	/** Bytes of HTML and, four times over, of Word XML: what gets parsed. */
	markupBytes: 256 * 1024 * 1024,
	/** Grid slots the tables of the HTML pages may lay out. */
	tableSlots: 2_000_000,
	/** Characters compared and copied while putting a OneNote export's resources by its pages. */
	searchedChars: 4_000_000_000,
	/** Bytes a notebook cabinet's parser decompresses to reach its files, one by one. */
	cabinetWork: 2 * 1024 ** 3
};

export type UploadCost = keyof typeof ALLOWANCE | 'unpackedBytes';

export class UploadBudget {
	private readonly remaining: Record<UploadCost, number>;

	constructor(unpackedBytes: number) {
		this.remaining = { ...ALLOWANCE, unpackedBytes };
	}

	left(cost: UploadCost): number {
		return this.remaining[cost];
	}

	/** Spends `amount`, or false where that much is not left. */
	take(cost: UploadCost, amount: number): boolean {
		if (amount > this.remaining[cost]) return false;
		this.remaining[cost] -= amount;
		return true;
	}
}

/** Lets every other request have its turn. One file's reading cannot be interrupted, so this
 * goes between files. */
export const yieldToOthers = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
