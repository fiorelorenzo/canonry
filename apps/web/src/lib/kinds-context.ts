import { getContext, setContext } from 'svelte';
import { KindCatalogue, shippedKindViews } from './kinds';

const KINDS_CONTEXT = Symbol('entity-kinds');

/** The shipped six and nothing else: what a surface rendered outside any universe layout
 * (the component gallery) reads. */
const SHIPPED_ONLY = new KindCatalogue(shippedKindViews(), 'en');

/** A getter, not a value, so the root layout can hand over a `$derived` catalogue and every
 * reader follows it when the page's data changes (a kind added, a locale switched). */
export function setKindCatalogue(read: () => KindCatalogue): void {
	setContext(KINDS_CONTEXT, read);
}

export function getKindCatalogue(): () => KindCatalogue {
	return getContext<(() => KindCatalogue) | undefined>(KINDS_CONTEXT) ?? (() => SHIPPED_ONLY);
}
