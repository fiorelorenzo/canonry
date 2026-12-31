/** Whether the reader has paused what moves by itself: the maps and the Loremaster. It lasts
 * until the page is loaded again: nothing is stored in the browser. */
export const motion = $state({ paused: false });
