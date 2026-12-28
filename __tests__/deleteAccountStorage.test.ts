import {
  collectUserFiles,
  removeFiles,
  type StorageApi,
} from '../supabase/functions/delete-account/storageCleanup';

/** In-memory storage: bucket → file paths. */
const fakeStorage = (files: Record<string, string[]>, failing: string[] = []): StorageApi => ({
  from: (bucket) => ({
    list: async (folder, { limit, offset }) => {
      const children = new Map<string, string | null>();
      for (const path of files[bucket] ?? []) {
        if (!path.startsWith(`${folder}/`)) continue;
        const [name, ...rest] = path.slice(folder.length + 1).split('/');
        children.set(name, rest.length ? null : 'file-id');
      }
      const data = [...children].map(([name, id]) => ({ name, id }));
      return { data: data.slice(offset, offset + limit), error: null };
    },
    remove: async (paths) => {
      if (failing.includes(bucket)) return { error: new Error('down') };
      files[bucket] = files[bucket].filter((p) => !paths.includes(p));
      return { error: null };
    },
  }),
});

describe('delete-account storage cleanup', () => {
  test('removes the user files and order photos, and nobody else’s', async () => {
    const files = {
      'user-id-documents': ['me/front.jpg', 'other/front.jpg'],
      orders: ['me/123/0.jpg', 'orders/o1/before/0.jpg', 'chat-o1/0.jpg', 'orders/o2/before/0.jpg'],
    };
    const storage = fakeStorage(files);

    const failed = await removeFiles(storage, await collectUserFiles(storage, 'me', ['o1']));

    expect(failed).toEqual([]);
    expect(files).toEqual({
      'user-id-documents': ['other/front.jpg'],
      orders: ['orders/o2/before/0.jpg'],
    });
  });

  test('lists past the first page', async () => {
    const files = { avatars: Array.from({ length: 250 }, (_, i) => `me/${i}.jpg`) };
    const storage = fakeStorage(files);

    await removeFiles(storage, await collectUserFiles(storage, 'me', []));

    expect(files.avatars).toEqual([]);
  });

  test('reports buckets that could not be cleaned', async () => {
    const storage = fakeStorage({ avatars: ['me/a.jpg'] }, ['avatars']);

    expect(await removeFiles(storage, await collectUserFiles(storage, 'me', []))).toEqual(['avatars']);
  });

  test('stops before deletion when a listing fails', async () => {
    const storage: StorageApi = {
      from: () => ({
        list: async () => ({ data: null, error: new Error('offline') }),
        remove: async () => ({ error: null }),
      }),
    };

    await expect(collectUserFiles(storage, 'me', [])).rejects.toThrow('offline');
  });
});
