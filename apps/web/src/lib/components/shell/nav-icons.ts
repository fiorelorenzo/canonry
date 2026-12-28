import BookOpenIcon from '@lucide/svelte/icons/book-open';
import CompassIcon from '@lucide/svelte/icons/compass';
import DicesIcon from '@lucide/svelte/icons/dices';
import FolderInputIcon from '@lucide/svelte/icons/folder-input';
import GlobeIcon from '@lucide/svelte/icons/globe';
import InboxIcon from '@lucide/svelte/icons/inbox';
import LibraryIcon from '@lucide/svelte/icons/library';
import MapIcon from '@lucide/svelte/icons/waypoints';
import RouteIcon from '@lucide/svelte/icons/route';
import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
import SlidersIcon from '@lucide/svelte/icons/sliders-horizontal';
import UserIcon from '@lucide/svelte/icons/user';
import UsersIcon from '@lucide/svelte/icons/users';
import type { AccountNavItem, NavId } from './nav.ts';

export const NAV_ICONS: Record<NavId, typeof InboxIcon> = {
	decide: InboxIcon,
	home: CompassIcon,
	entries: LibraryIcon,
	map: MapIcon,
	rules: ScrollTextIcon,
	campaign: RouteIcon,
	table: DicesIcon,
	players: UsersIcon,
	settings: SlidersIcon,
	import: FolderInputIcon
};

export const ACCOUNT_NAV_ICONS: Record<AccountNavItem['id'], typeof InboxIcon> = {
	universes: GlobeIcon,
	account: UserIcon,
	docs: BookOpenIcon
};
