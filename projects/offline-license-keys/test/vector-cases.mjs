// SPDX-License-Identifier: MIT
// The payloads behind test/vectors.json. All fictional.
export const CASES = [
  { name: 'minimal, no features, never expires', payload: { v: 1, product: 'recipe-box', features: [], issued: '2026-01-15', id: 'A1' } },
  { name: 'features and an expiry date', payload: { v: 1, product: 'recipe-box', features: ['export', 'sync'], issued: '2026-03-01', expires: '2027-02-28', id: 'ORDER-1042' } },
  { name: 'longer product and id', payload: { v: 1, product: 'garden-planner-desktop', features: ['pro'], issued: '2030-12-31', expires: '2031-12-31', id: 'INV-2030-000981' } },
];
