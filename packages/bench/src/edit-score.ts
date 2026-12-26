/**
 * The entries planned after an edit, against its labels. An entry the labels call a copy holds the
 * edited statement only because the labelled world copies whole passages into every entry they
 * name: planning it is neither right nor wrong, so it is left out before anything is counted.
 */
export interface EditTargets {
	touch: readonly string[];
	notTouch: readonly string[];
	copies: readonly string[];
}

const share = (part: number, of: number) => (of === 0 ? undefined : part / of);

export function scoreTargets(planned: readonly string[], edit: EditTargets) {
	const counted = planned.filter((name) => !edit.copies.includes(name));
	const hits = counted.filter((name) => edit.touch.includes(name)).length;
	const barred = counted.filter((name) => edit.notTouch.includes(name)).length;
	const first = counted.findIndex((name) => edit.touch.includes(name));
	return {
		touchPrecision: share(hits, counted.length),
		touchRecall: share(hits, edit.touch.length),
		firstRank: edit.touch.length === 0 ? undefined : first === -1 ? 0 : 1 / (first + 1),
		spared: edit.notTouch.length === 0 ? undefined : 1 - barred / edit.notTouch.length,
		quiet: edit.touch.length === 0 ? counted.length === 0 : undefined,
		planned: counted.length,
		wrongTouched: barred
	};
}
