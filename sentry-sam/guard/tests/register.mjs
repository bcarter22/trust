// SPDX-License-Identifier: FSL-1.1-MIT
// Lets Node load the exported TypeScript as it is. The source imports sibling files without an
// extension (`./readonly-get`), as the bundler allows; this hook retries such an import with ".ts".
// Used with: node --experimental-transform-types --import ./guard/tests/register.mjs --test ...
import { register } from 'node:module';

register('./resolve-ts.mjs', import.meta.url);
