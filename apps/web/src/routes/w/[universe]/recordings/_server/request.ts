import { error } from '@sveltejs/kit';
import type { z } from 'zod';
import { asUuid } from '#lib/server/uuid.ts';

/** The JSON body as `schema` reads it, or a 400. */
export async function body<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
	const parsed = schema.safeParse(await request.json().catch(() => ({})));
	if (!parsed.success) error(400, 'The request is not one this route takes.');
	return parsed.data;
}

export function recordingId(params: { id?: string }): string {
	const id = asUuid(params.id);
	if (!id) error(404, 'No such recording.');
	return id;
}
