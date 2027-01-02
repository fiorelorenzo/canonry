import type { ClientInit } from '@sveltejs/kit/hooks';
import { DEFAULT_LOCALE, loadMessages, toLocale } from '#lib/i18n/index.ts';

/** The reader's catalogue, before the page the server wrote in it comes alive (LOR-2282). */
export const init: ClientInit = () =>
	loadMessages(toLocale(document.documentElement.lang) ?? DEFAULT_LOCALE);
