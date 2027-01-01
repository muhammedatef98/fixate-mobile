/**
 * Session storage of the computer version of the admin area. Browsers have no
 * keychain, so the session lives in this browser profile until sign-out.
 */
export const secureStorageAdapter = {
  getItem: async (key: string): Promise<string | null> => window.localStorage.getItem(key),
  setItem: async (key: string, value: string): Promise<void> => window.localStorage.setItem(key, value),
  removeItem: async (key: string): Promise<void> => window.localStorage.removeItem(key),
};
