// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * packages/license/public-key.txt holds the production PUBLIC key: one line of 64 hex characters.
 * Lines starting with "#" are notes. Until the owner runs `npm run license:keygen` it holds
 * PLACEHOLDER_PUBLIC_KEY, which can never verify any key (it is not a key at all), and the release
 * script refuses to package a build made with it.
 */
export const PLACEHOLDER_PUBLIC_KEY = 'PLACEHOLDER-NOT-A-REAL-PUBLIC-KEY';

/** The key line of the file (placeholder included), or '' if there is none. */
export function publicKeyFromFile(text: string): string {
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    return line;
  }
  return '';
}

/** True only for a real-looking production key: 64 hex characters, not the placeholder. */
export const isRealPublicKey = (line: string): boolean => /^[0-9a-fA-F]{64}$/.test(line);
