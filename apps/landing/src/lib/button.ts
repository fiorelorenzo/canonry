/* The landing's buttons, in the product's own shapes (apps/web's `ui/button`): primary
 * is ink, outline sits on the panel. The landing is MIT and imports nothing from the
 * product, so the two classes live here. */
const BUTTON =
	'inline-flex items-center justify-center gap-2 rounded-md border-[1.5px] text-body font-semibold whitespace-nowrap transition-colors disabled:opacity-45';

export const PRIMARY_BUTTON = `${BUTTON} h-10 border-primary bg-primary px-4 text-primary-foreground hover:border-primary-hover hover:bg-primary-hover`;

export const OUTLINE_BUTTON = `${BUTTON} h-10 border-line-2 bg-panel px-4 text-ink hover:border-ink hover:bg-panel-2`;

export const SMALL_OUTLINE_BUTTON = `${BUTTON} h-8 border-line-2 bg-panel px-3 text-ink hover:border-ink hover:bg-panel-2`;
