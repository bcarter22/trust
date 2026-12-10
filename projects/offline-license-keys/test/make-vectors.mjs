// SPDX-License-Identifier: MIT
// Regenerate test/vectors.json (only needed if the format changes on purpose):
//   node test/make-vectors.mjs > test/vectors.json
import { mint } from '../src/index.mjs';
import { testKeyPair } from './helpers.mjs';
import { CASES } from './vector-cases.mjs';

const kp = await testKeyPair();
const out = [];
for (const c of CASES) out.push({ name: c.name, payload: c.payload, expected: await mint({ payload: c.payload, privateKey: kp.privateKey }) });
console.log(JSON.stringify(out, null, 2));
