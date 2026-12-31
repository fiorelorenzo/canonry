/* The landing's buttons (LV1): a fill and no edge. Primary is ink, secondary a control on
 * whatever it stands on, quiet is text until pointed at. The landing is MIT and imports
 * nothing from the product, so the classes live here. */
const BUTTON =
	'inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-[color,background-color,scale] disabled:opacity-45 motion-safe:active:scale-[0.97]';

const PRIMARY = 'bg-primary text-primary-foreground hover:bg-primary-hover';
const SECONDARY = 'bg-control text-ink hover:bg-frame-2';
const QUIET = 'text-ink hover:bg-frame-2';

const SMALL = 'min-h-11 rounded-md px-3.5 text-body';
const LARGE = 'min-h-14 rounded-lg px-7 text-title';

export const PRIMARY_BUTTON = `${BUTTON} ${PRIMARY} ${SMALL}`;
export const SECONDARY_BUTTON = `${BUTTON} ${SECONDARY} ${SMALL}`;
export const QUIET_BUTTON = `${BUTTON} ${QUIET} ${SMALL}`;
export const PRIMARY_BUTTON_LARGE = `${BUTTON} ${PRIMARY} ${LARGE}`;
