/**
 * The largest file each upload takes (LOR-1702), for the form that says it, the browser check
 * before the upload and the server's refusal. The import number is the import engine's own
 * `maxArchiveBytes`, and `BODY_SIZE_LIMIT` in `docker/Dockerfile` has to leave room for it
 * plus the multipart framing: `body-limit.test.ts` holds both.
 */
export const MAX_IMPORT_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = 25 * 1024 * 1024;

export const MAX_IMPORT_UPLOAD_MB = MAX_IMPORT_UPLOAD_BYTES / (1024 * 1024);
export const MAX_IMAGE_UPLOAD_MB = MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024);
