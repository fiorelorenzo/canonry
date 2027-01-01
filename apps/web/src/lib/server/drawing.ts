/**
 * The entries a picture is being drawn for right now (LOR-2265), so that a page reloaded in the
 * middle of it shows the wait again. In memory: a stack runs one web process, and a restart
 * ends the drawing with it.
 */
const running = new Map<string, number>();

export const isDrawing = (entityId: string): boolean => running.has(entityId);

export async function whileDrawing<T>(entityId: string, draw: () => Promise<T>): Promise<T> {
	running.set(entityId, (running.get(entityId) ?? 0) + 1);
	try {
		return await draw();
	} finally {
		const left = running.get(entityId)! - 1;
		if (left) running.set(entityId, left);
		else running.delete(entityId);
	}
}
