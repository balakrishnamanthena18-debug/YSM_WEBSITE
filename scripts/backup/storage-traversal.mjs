import { assertSafeRelativePath } from './security.mjs';

/**
 * Recursively traverses a Supabase Storage bucket using paginated `list(bucket, prefix, limit, offset)`
 * calls. Deduplicates objects by canonical `bucket/path` key to guard against concurrent mutations.
 * Returns { objects, uniqueListedCount, emptyFolders }.
 */
export async function listBucketObjectsRecursive(
  listPageFn,
  bucket,
  { pageSize = 1000 } = {}
) {
  const objectMap = new Map();
  const emptyFolders = new Set();

  async function walk(prefix) {
    let offset = 0;
    let totalInPrefix = 0;

    while (true) {
      const entries = await listPageFn({ bucket, prefix, limit: pageSize, offset });
      if (!Array.isArray(entries) || entries.length === 0) {
        if (offset === 0 && prefix !== '') {
          emptyFolders.add(assertSafeRelativePath(prefix));
        }
        break;
      }

      totalInPrefix += entries.length;
      for (const entry of entries) {
        const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        assertSafeRelativePath(relPath);

        if (entry.id === null || entry.id === undefined) {
          await walk(relPath);
        } else {
          const canonicalKey = `${bucket}/${relPath}`;
          objectMap.set(canonicalKey, {
            bucket,
            path: relPath,
            size: typeof entry.metadata?.size === 'number' ? entry.metadata.size : entry.size ?? null,
            mimeType: entry.metadata?.mimetype || entry.mimeType || 'application/octet-stream',
            updatedAt: entry.updated_at || entry.updatedAt || null,
          });
        }
      }

      if (entries.length < pageSize) break;
      offset += entries.length;
    }

    if (totalInPrefix === 0 && prefix !== '') {
      emptyFolders.add(assertSafeRelativePath(prefix));
    }
  }

  await walk('');
  const objects = Array.from(objectMap.values());
  return {
    objects,
    uniqueListedCount: objectMap.size,
    emptyFolders: Array.from(emptyFolders),
  };
}
