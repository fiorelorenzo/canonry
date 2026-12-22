/* The landing's buttons, in the product's own shapes (apps/web's `ui/button`): primary
 * is ink, outline sits on the panel, quiet is text until pointed at. The landing is MIT and
 * imports nothing from the product, so the classes live here. */
const BUTTON =
	'inline-flex items-center justify-center gap-2 rounded-md border-[1.5px] font-semibold whitespace-nowrap transition-colors disabled:opacity-45';

const PRIMARY =
	'border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover';
const OUTLINE = 'border-line-2 bg-panel text-ink hover:border-ink hover:bg-panel-2';
const QUIET = 'border-transparent text-ink hover:bg-frame';

const SMALL = 'min-h-8 px-3 text-body';
const MEDIUM = 'min-h-10 px-4 text-body';
const LARGE = 'min-h-12 px-5 text-title';

export const PRIMARY_BUTTON = `${BUTTON} ${PRIMARY} ${MEDIUM}`;
export const OUTLINE_BUTTON = `${BUTTON} ${OUTLINE} ${MEDIUM}`;
export const PRIMARY_BUTTON_SMALL = `${BUTTON} ${PRIMARY} ${SMALL}`;
export const OUTLINE_BUTTON_SMALL = `${BUTTON} ${OUTLINE} ${SMALL}`;
export const QUIET_BUTTON_SMALL = `${BUTTON} ${QUIET} ${SMALL}`;
export const PRIMARY_BUTTON_LARGE = `${BUTTON} ${PRIMARY} ${LARGE}`;
export const OUTLINE_BUTTON_LARGE = `${BUTTON} ${OUTLINE} ${LARGE}`;
export const QUIET_BUTTON_LARGE = `${BUTTON} ${QUIET} ${LARGE}`;
