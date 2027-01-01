/** The one dependency the balance is loaded under (LOR-2268): a form action reloads it already,
 * so only a spend made by `fetch` has to say so. */
import { invalidate } from '$app/navigation';

export const CREDITS_KEY = 'app:credits';

export const refreshCredits = () => invalidate(CREDITS_KEY);
