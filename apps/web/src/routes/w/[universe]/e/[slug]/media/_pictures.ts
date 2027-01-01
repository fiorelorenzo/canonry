/** What the two picture routes share: who may spend, and what a GM reads when no picture came. */
import { error } from '@sveltejs/kit';
import { InsufficientCreditsError } from '@canonry/ai';
import {
	AiDisabledError,
	ImageModelNotConfiguredError,
	MediaAssetNotOwnedError,
	PictureFailedError,
	PictureRefusedError,
	PictureTooLargeError,
	PictureTimeoutError,
	RetouchInputError
} from '@canonry/media';
import type { MediaAssetRow } from '@canonry/db';
import type { Locale } from '@canonry/lang';
import { messages } from '#lib/i18n/index.ts';
import { ownKeyMessage } from '#lib/server/own-key.ts';

/** A version as a screen needs it. */
export function pictureJson(asset: MediaAssetRow) {
	const { id, mimeType, generated, credits, parentId, instruction } = asset;
	return { id, mimeType, generated, credits, parentId, instruction };
}

/** Turns what drawing or retouching threw into the answer the GM reads. Nothing here was
 * charged: a call that ends without a picture gives its credits back. */
export function pictureError(locale: Locale, err: unknown): never {
	const t = messages(locale).entry;
	if (err instanceof PictureRefusedError) error(422, t.media.pictureRefused);
	if (err instanceof PictureTimeoutError) error(504, t.media.pictureTimedOut);
	if (err instanceof PictureTooLargeError) error(413, t.media.pictureTooLarge);
	if (err instanceof AiDisabledError) error(409, t.errors.generationOff);
	if (err instanceof InsufficientCreditsError) {
		error(402, t.errors.notEnoughCredits);
	}
	if (err instanceof MediaAssetNotOwnedError) error(404, t.errors.noSuchImage);
	if (err instanceof RetouchInputError) error(400, t.media.retouch.invalid);
	const keyFailed = ownKeyMessage(locale, err);
	if (keyFailed) error(502, keyFailed);
	console.error(err);
	// A misconfiguration a GM cannot fix and must not be told to retry.
	if (err instanceof ImageModelNotConfiguredError) error(503, t.errors.imagesNotSetUp);
	if (err instanceof PictureFailedError) error(502, t.media.pictureFailed);
	error(502, t.errors.imageServiceFailed);
}
