/**
 * Search text that is safe inside a PostgREST `or(...)` filter: commas, dots in
 * brackets and quotes there are syntax, so typing them would break the search
 * or add conditions to it. `%` and `*` are wildcards (`_` stays: emails have it,
 * and it still matches itself).
 */
export const searchTerm = (text: string): string =>
  text.replace(/[%*,()"\\]/g, ' ').replace(/\s+/g, ' ').trim();
