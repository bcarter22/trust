// SPDX-License-Identifier: FSL-1.1-MIT
// The code-ban lint rules (guard/lint/eslint.config.js, extracted from the private eslint.config.js):
// the exported source passes them, and each banned construct is caught where it is banned.
// Needs the dev dependencies (npm ci); skipped with a note when they are not installed.
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let ESLint = null;
try {
  ({ ESLint } = await import('eslint'));
} catch {
  ESLint = null;
}
const skip = ESLint ? false : 'eslint is not installed (run npm ci in sentry-sam/)';
const eslint = () => new ESLint({ cwd: ROOT, overrideConfigFile: 'guard/lint/eslint.config.js' });

async function errors(code, filePath) {
  const [r] = await eslint().lintText(code, { filePath: resolve(ROOT, filePath) });
  // A parse error is also an "error"; it must not count as a rule catching something.
  assert.deepEqual(r.messages.filter((m) => m.fatal), [], `the planted code does not parse: ${code}`);
  return r.messages.filter((m) => m.severity === 2 && m.ruleId);
}

describe('code-ban lint rules', { skip }, () => {
  it('the exported guard, licence and storage code passes them', async () => {
    const results = await eslint().lintFiles(['guard/src/**/*.ts', 'license-verify/**/*.ts', 'storage/**/*.ts']);
    assert.ok(results.length >= 15, `linted ${results.length} files`);
    const bad = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.message}`));
    assert.deepEqual(bad, []);
  });

  it('the one fetch passes only because of its own, visible exception', async () => {
    const results = await eslint().lintFiles(['guard/src/readonly-get.ts']);
    assert.equal(results[0].messages.length, 0);
    const errs = await errors('export const f = () => fetch("/x");\n', 'guard/src/other.ts');
    assert.ok(errs.length > 0);
  });

  const everywhere = {
    'fetch()': 'fetch("https://example.net");',
    'globalThis.fetch': 'globalThis.fetch("/x");',
    'XMLHttpRequest': 'new XMLHttpRequest();',
    'WebSocket': 'new WebSocket("wss://x");',
    'EventSource': 'new EventSource("/x");',
    'sendBeacon': 'navigator.sendBeacon("/x", "d");',
    'eval': 'eval("1");',
    'new Function': 'new Function("return 1");',
    'importScripts': 'importScripts("x.js");',
    'a computed dynamic import': 'const p = "x"; import(p);',
    'innerHTML assignment': 'document.body.innerHTML = "<b>x</b>";',
    'insertAdjacentHTML': 'document.body.insertAdjacentHTML("beforeend", "<b>x</b>");',
  };
  for (const [what, code] of Object.entries(everywhere)) {
    it(`bans ${what} everywhere (licence and storage code too)`, async () => {
      assert.ok((await errors(code, 'storage/planted.ts')).length > 0, 'storage');
      assert.ok((await errors(code, 'license-verify/src/planted.ts')).length > 0, 'license');
      assert.ok((await errors(code, 'guard/src/planted.ts')).length > 0, 'guard');
    });
  }

  const inGmail = {
    'clicking': 'document.querySelector("a")?.click();',
    'focusing': 'document.querySelector("input")?.focus();',
    'submitting a form': 'document.querySelector("form")?.submit();',
    'dispatching an event': 'document.body.dispatchEvent(new Event("x"));',
    'creating a mouse event': 'new MouseEvent("click");',
    'history.pushState': 'history.pushState({}, "", "/x");',
    'location.assign': 'location.assign("/x");',
    'writing location.href': 'location.href = "/x";',
    'window.open': 'window.open("https://example.net");',
    'postMessage': 'window.postMessage("x", "*");',
    'reading cookies': 'const c = document.cookie;',
    'page localStorage': 'const s = window.localStorage;',
    'writing a field value': 'const i = document.querySelector("input") as HTMLInputElement; i.value = "x";',
  };
  for (const [what, code] of Object.entries(inGmail)) {
    it(`bans ${what} in the Gmail-side code`, async () => {
      assert.ok((await errors(code, 'guard/src/planted.ts')).length > 0);
    });
  }
});
