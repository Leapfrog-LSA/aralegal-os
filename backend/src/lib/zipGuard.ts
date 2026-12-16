import { inflateRawSync } from "zlib";
import JSZip from "jszip";

// A Word file is a zip archive: a few hundred KB can expand to gigabytes and
// take the whole app down. Real files stay far below this limit.
const MAX_EXPANDED_BYTES = 300 * 1024 * 1024;
const MAX_ENTRIES = 10_000;

/**
 * True when the buffer is not a zip, or expands within the limits. Entries
 * are really inflated, with a cap, because the declared sizes can lie.
 */
export async function isSafeZip(buffer: Buffer): Promise<boolean> {
    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(buffer);
    } catch {
        return true; // not a zip, or damaged: the document readers report it
    }
    const entries = Object.values(zip.files);
    if (entries.length > MAX_ENTRIES) return false;
    let left = MAX_EXPANDED_BYTES;
    for (const entry of entries) {
        const data = (
            entry as unknown as {
                _data?: { compressedContent?: Uint8Array; compressedSize?: number; uncompressedSize?: number };
            }
        )._data;
        const content = data?.compressedContent;
        if (!content?.length) continue;
        if (data!.compressedSize === data!.uncompressedSize) {
            left -= content.length; // stored without compression
        } else {
            try {
                left -= inflateRawSync(content, { maxOutputLength: left }).length;
            } catch (err) {
                if ((err as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") return false;
            }
        }
        if (left <= 0) return false;
    }
    return true;
}
