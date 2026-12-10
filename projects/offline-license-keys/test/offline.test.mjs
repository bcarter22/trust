// SPDX-License-Identifier: MIT
// Offline proof: with fetch and every Node network module rigged to throw (and count), verify
// still succeeds, and nothing tried to reach the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { mint, verify } from '../src/index.mjs';
import { SAMPLE, testKeyPair } from './helpers.mjs';

test('verify makes zero network attempts', async () => {
  const kp = await testKeyPair();
  const key = await mint({ payload: SAMPLE, privateKey: kp.privateKey });

  const attempts = [];
  const restore = [];
  const trap = (obj, name, label) => {
    const original = obj[name];
    restore.push(() => { obj[name] = original; });
    obj[name] = (...args) => {
      attempts.push(label);
      throw new Error(`network blocked: ${label}`);
    };
  };
  trap(globalThis, 'fetch', 'fetch');
  if (globalThis.WebSocket) trap(globalThis, 'WebSocket', 'WebSocket');
  for (const [mod, label] of [[http, 'http'], [https, 'https']]) {
    trap(mod, 'request', `${label}.request`);
    trap(mod, 'get', `${label}.get`);
  }
  trap(net, 'connect', 'net.connect');
  trap(net, 'createConnection', 'net.createConnection');
  trap(net.Socket.prototype, 'connect', 'net.Socket.connect');
  trap(tls, 'connect', 'tls.connect');
  trap(dgram, 'createSocket', 'dgram.createSocket');
  trap(dns, 'lookup', 'dns.lookup');
  trap(dns.promises, 'lookup', 'dns.promises.lookup');
  try {
    // prove the traps work
    await assert.rejects(async () => globalThis.fetch('https://example.invalid/'), /network blocked/);
    assert.throws(() => net.connect(80, 'example.invalid'), /network blocked/);
    attempts.length = 0;

    const ok = await verify(key, kp.publicKey, { product: 'recipe-box', now: '2026-06-01' });
    assert.deepEqual(ok, { ok: true, payload: SAMPLE });
    const bad = await verify(key.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')), kp.publicKey);
    assert.equal(bad.reason, 'typo');
    assert.deepEqual(attempts, [], 'no network attempts');
  } finally {
    for (const r of restore.reverse()) r();
  }
});
