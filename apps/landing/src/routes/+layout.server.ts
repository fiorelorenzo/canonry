/**
 * `url.origin` rides along here rather than being read from an env var per
 * page: `adapter-node` rewrites every request's `url` using its own `ORIGIN`
 * variable (set to `https://canonry.io` in the deployed stack), so this is the one
 * place that turns "the site's own origin" into a value every page's head block can
 * use to build an absolute image URL, instead of each of them hardcoding the host.
 */
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ url }) => {
	return {
		origin: url.origin
	};
};
