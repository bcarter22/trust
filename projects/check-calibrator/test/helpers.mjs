// SPDX-License-Identifier: MIT
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
/* a hook or a parent git command would otherwise point anything git-related at the wrong repo */
for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
