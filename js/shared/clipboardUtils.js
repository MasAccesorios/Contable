/**
 * Copia una imagen (Blob o File) al portapapeles del sistema usando la Clipboard API.
 * Retorna un resultado explícito sin fallos silenciosos.
 *
 * @param {Blob|File|null|undefined} imageFile
 * @param {object} [deps]
 * @returns {Promise<{ ok: boolean, reason: string|null, error?: unknown }>}
 */
export async function copyImageToClipboard(imageFile, deps = {}) {
    if (!imageFile) {
        return { ok: false, reason: 'missing-image' };
    }

    const clipboard = 'clipboard' in deps
        ? deps.clipboard
        : (typeof navigator !== 'undefined' ? navigator.clipboard : undefined);

    const ClipboardItemCtor = 'ClipboardItemCtor' in deps
        ? deps.ClipboardItemCtor
        : (typeof ClipboardItem !== 'undefined' ? ClipboardItem : undefined);

    if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItemCtor !== 'function') {
        return { ok: false, reason: 'unsupported' };
    }

    try {
        const mimeType = imageFile.type || 'image/png';
        await clipboard.write([
            new ClipboardItemCtor({ [mimeType]: imageFile })
        ]);
        return { ok: true, reason: null };
    } catch (error) {
        return { ok: false, reason: 'write-failed', error };
    }
}
