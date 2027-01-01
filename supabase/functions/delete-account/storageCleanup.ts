// Storage has no foreign keys, so deleting the auth user leaves their files
// (ID scans, selfies, order photos) behind. This lists and removes them.

const USER_BUCKETS = [
  'user-id-documents',
  'technician-docs',
  'avatars',
  'market-images',
  'community',
  'orders',
];
const PAGE_SIZE = 100;
const MAX_DEPTH = 4;

export interface StorageBucketApi {
  list(
    path: string,
    options: { limit: number; offset: number },
  ): Promise<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
  remove(paths: string[]): Promise<{ error: unknown }>;
}
export interface StorageApi {
  from(bucket: string): StorageBucketApi;
}
export interface FileGroup {
  bucket: string;
  paths: string[];
}

/** Every file path under `folder`; entries without an id are sub-folders. */
async function listFiles(api: StorageBucketApi, folder: string, depth = 0): Promise<string[]> {
  if (depth > MAX_DEPTH) return [];
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await api.list(folder, { limit: PAGE_SIZE, offset });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = `${folder}/${entry.name}`;
      if (entry.id) files.push(path);
      else files.push(...(await listFiles(api, path, depth + 1)));
    }
    if (entries.length < PAGE_SIZE) return files;
  }
}

/** Files owned by the user, plus the photos and chat images of their orders. */
export async function collectUserFiles(
  storage: StorageApi,
  userId: string,
  orderIds: string[],
): Promise<FileGroup[]> {
  const groups: FileGroup[] = [];
  for (const bucket of USER_BUCKETS) {
    const folders =
      bucket === 'orders'
        ? [userId, `market/${userId}`, ...orderIds.flatMap((id) => [`orders/${id}`, `chat-${id}`])]
        : [userId];
    const paths: string[] = [];
    for (const folder of folders) paths.push(...(await listFiles(storage.from(bucket), folder)));
    if (paths.length) groups.push({ bucket, paths });
  }
  return groups;
}

/** Removes the files; returns the buckets where something could not be removed. */
export async function removeFiles(storage: StorageApi, groups: FileGroup[]): Promise<string[]> {
  const failed = new Set<string>();
  for (const { bucket, paths } of groups) {
    for (let i = 0; i < paths.length; i += PAGE_SIZE) {
      const chunk = paths.slice(i, i + PAGE_SIZE);
      const first = await storage.from(bucket).remove(chunk);
      if (first.error && (await storage.from(bucket).remove(chunk)).error) failed.add(bucket);
    }
  }
  return [...failed];
}
