// SPDX-License-Identifier: MIT
// Android permissions: the merged manifest may request ONLY the permissions in the allowlist, each with a
// reason. Also flags two application settings that undercut "nothing leaves the device":
// android:usesCleartextTraffic="true", and android:allowBackup (on unless set to "false").
import { fields } from './allow.mjs';

const APP_SETTINGS = ['allowBackup', 'usesCleartextTraffic'];

/** Attributes of one tag's attribute text, as { 'android:name': '…' }. */
export function attrs(text) {
  const out = {};
  for (const m of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = m[2] ?? m[3];
  return out;
}

/** What a manifest asks for: { permissions: [{ name, line }], application: { allowBackup, usesCleartextTraffic } | null }. */
export function readManifest(xml) {
  // blank comments, keeping offsets so line numbers stay true
  const text = xml.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  const line = (i) => text.slice(0, i).split('\n').length;
  const permissions = [];
  for (const m of text.matchAll(/<(uses-permission(?:-sdk-23|-sdk-m)?)\b([^>]*?)\/?>/g)) {
    const a = attrs(m[2]);
    if (a['tools:node'] === 'remove' || a['tools:node'] === 'removeAll') continue; // a source manifest removing a library's permission
    if (a['android:name']) permissions.push({ name: a['android:name'], line: line(m.index) });
  }
  const app = /<application\b([^>]*)>/.exec(text);
  let application = null;
  if (app) {
    const a = attrs(app[1]);
    application = { allowBackup: a['android:allowBackup'] ?? null, usesCleartextTraffic: a['android:usesCleartextTraffic'] ?? null, line: line(app.index) };
  }
  return { permissions, application };
}

/** Validate permissions.allow.json. Returns { problems, permissions: Map<name, reason>, settings: Map<setting, reason> }. */
export function readPermissionAllow(json, where = 'permissions.allow.json') {
  const problems = fields(json, where, { permissions: 'array', application: 'object?' });
  const permissions = new Map();
  const settings = new Map();
  if (problems.length) return { problems, permissions, settings };
  json.permissions.forEach((e, k) => {
    const p = fields(e, `${where}: permissions[${k}]`, { name: 'string', reason: 'string' });
    if (p.length) problems.push(...p);
    else if (permissions.has(e.name)) problems.push(`${where}: ${e.name} is listed twice`);
    else permissions.set(e.name, e.reason);
  });
  for (const [k, v] of Object.entries(json.application || {})) {
    if (!APP_SETTINGS.includes(k)) { problems.push(`${where}: application: unknown setting "${k}" (known: ${APP_SETTINGS.join(', ')})`); continue; }
    const p = fields(v, `${where}: application.${k}`, { reason: 'string' });
    if (p.length) problems.push(...p);
    else settings.set(k, v.reason);
  }
  return { problems, permissions, settings };
}

/**
 * @returns {{ ok: boolean, failures: string[], notes: string[], requested: string[] }}
 */
export function checkPermissions(xml, allowJson, { manifestName = 'AndroidManifest.xml', allowName } = {}) {
  const allow = readPermissionAllow(allowJson, allowName);
  if (allow.problems.length) return { ok: false, config: true, failures: allow.problems, notes: [], requested: [] };
  const m = readManifest(xml);
  const failures = [];
  const notes = [];
  const seen = new Set();
  for (const p of m.permissions) {
    if (seen.has(p.name)) continue;
    seen.add(p.name);
    if (!allow.permissions.has(p.name)) failures.push(`${manifestName}:${p.line}: ${p.name} is not in the allowlist`);
  }
  for (const name of allow.permissions.keys()) if (!seen.has(name)) notes.push(`${name} is allowed but not requested (you can drop it from the allowlist)`);
  if (!m.application) notes.push(`${manifestName}: no <application> element found; backup and cleartext settings not checked`);
  else {
    const line = m.application.line;
    if (m.application.usesCleartextTraffic === 'true' && !allow.settings.has('usesCleartextTraffic')) failures.push(`${manifestName}:${line}: android:usesCleartextTraffic="true" lets the app send unencrypted HTTP`);
    if (m.application.allowBackup !== 'false' && !allow.settings.has('allowBackup')) {
      failures.push(m.application.allowBackup === null
        ? `${manifestName}:${line}: android:allowBackup is not set, and Android treats that as "true": app data can be copied off the device by backup`
        : `${manifestName}:${line}: android:allowBackup="${m.application.allowBackup}" lets app data be copied off the device by backup`);
    }
  }
  return { ok: failures.length === 0, failures, notes, requested: [...seen] };
}
