// SPDX-License-Identifier: MIT
// Read and rewrite a repository's git config file (.git/config, config.worktree) without running git.
// Running `git config` on an untrusted repo would already read its config; parsing it ourselves means
// nothing from the repo is ever executed, and we never print a value (credential helpers can hold secrets).

/**
 * Keys that make git run a program, load more config, or redirect where it talks to.
 * Matched on the lower-cased section, subsection and key name. `whole: true` drops the section entirely.
 * @type {Array<{ section: RegExp, sub?: RegExp | null, key?: RegExp, whole?: boolean, value?: RegExp, why: string }>}
 */
export const GIT_CONFIG_RULES = [
  { section: /^core$/, key: /^(hookspath|fsmonitor|sshcommand|editor|pager|askpass|gitproxy|worktree|alternaterefscommand)$/, why: 'runs a program or moves git elsewhere' },
  { section: /^credential$/, why: 'credential helpers run programs', whole: true },
  { section: /^filter$/, why: 'clean/smudge/process filters run programs on add and checkout', whole: true },
  { section: /^diff$/, key: /^(textconv|command|external)$/, why: 'diff drivers run programs' },
  { section: /^(difftool|mergetool)$/, key: /^(cmd|path)$/, why: 'tool commands run programs' },
  { section: /^merge$/, key: /^driver$/, why: 'merge drivers run programs' },
  { section: /^(include|includeif)$/, why: 'includes load config from other files', whole: true },
  { section: /^url$/, why: 'insteadOf rewrites where git fetches and pushes', whole: true },
  { section: /^sequence$/, key: /^editor$/, why: 'runs an editor program' },
  { section: /^gpg$/, key: /^program$/, why: 'runs a signing program' },
  { section: /^pager$/, why: 'per-command pagers run programs', whole: true },
  { section: /^alias$/, value: /^\s*"?!/, why: 'shell aliases run programs' },
  { section: /^remote$/, key: /^(uploadpack|receivepack|vcs|proxy)$/, why: 'runs a remote helper or program' },
  { section: /^protocol$/, key: /^allow$/, why: 'can enable the ext:: transport, which runs programs' },
  { section: /^uploadpack$/, key: /^packobjectshook$/, why: 'runs a program on fetch' },
  { section: /^ssh$/, key: /^variant$/, why: 'changes how ssh is run' },
  { section: /^(web|browser|man)$/, key: /^(browser|cmd|path)$/, why: 'runs a browser or viewer program' },
  { section: /^sendemail$/, why: 'can name a program as the mail server', whole: true },
  { section: /^trace2$/, why: 'writes traces to files or sockets', whole: true },
  { section: /^submodule$/, why: 'submodule settings (de-initialised)', whole: true },
];

const HEADER = /^\s*\[\s*([A-Za-z0-9][A-Za-z0-9.-]*)(?:\s+"((?:[^"\\\n]|\\.)*)")?\s*\]\s*(.*)$/;
const KEY = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/;
const BLANK = /^\s*([#;].*)?$/;

/** a line continues onto the next when it ends with an odd number of backslashes */
const continues = (line) => (line.match(/\\+$/)?.[0].length ?? 0) % 2 === 1;

function ruleFor(section, sub, key, value) {
  for (const r of GIT_CONFIG_RULES) {
    if (!r.section.test(section)) continue;
    if (r.whole) return r;
    if (r.key && !r.key.test(key)) continue;
    if (r.value && !r.value.test(value ?? '')) continue;
    return r;
  }
  return null;
}

/**
 * Remove every risky key from a git config file's text.
 * @param {string} text
 * @returns {{ text: string, removed: string[], unparseable: number | null }}
 *   removed: "section.key" names (subsections shown as *, never values); unparseable: 1-based line
 *   number of the first line this parser does not understand (the caller must then fail closed).
 */
export function cleanGitConfig(text) {
  const lines = text.split(/\r?\n/);
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === '';
  if (finalNewline) lines.pop();
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const out = [];
  const removed = [];
  let section = null; let sub = null; let dropSection = false;
  const note = (s, k) => { const name = `${s}${sub !== null ? '.*' : ''}${k ? `.${k}` : ''}`; if (!removed.includes(name)) removed.push(name); };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (BLANK.test(line)) { if (!dropSection) out.push(line); continue; }
    const h = HEADER.exec(line);
    let rest = null;
    if (h) {
      const name = h[1].toLowerCase();
      /* the old [section.subsection] spelling */
      const dot = h[2] === undefined ? name.indexOf('.') : -1;
      section = dot > 0 ? name.slice(0, dot) : name;
      sub = dot > 0 ? h[1].slice(dot + 1) : h[2] ?? null;
      const r = ruleFor(section, sub, '', '');
      dropSection = Boolean(r?.whole);
      if (dropSection) note(section, '');
      else out.push(h[3] && !BLANK.test(h[3]) ? line.slice(0, line.length - h[3].length).trimEnd() : line);
      rest = h[3] && !BLANK.test(h[3]) ? h[3] : null; /* "[core] hooksPath = x" on one line */
      if (rest === null) continue;
      line = rest;
    }
    if (section === null) return { text, removed, unparseable: i + 1 };
    /* gather a value that continues over several lines */
    const start = i;
    let full = line;
    while (continues(full) && i + 1 < lines.length) { i++; full = full.replace(/\\$/, '') + lines[i]; }
    const k = KEY.exec(full.replace(/\s[#;][^"]*$/, ''));
    if (!k) return { text, removed, unparseable: start + 1 };
    if (dropSection) continue;
    const r = ruleFor(section, sub, k[1].toLowerCase(), k[2]);
    if (r) { note(section, k[1].toLowerCase()); continue; }
    if (rest !== null) out.push(`\t${rest}`);
    else for (let j = start; j <= i; j++) out.push(lines[j]);
  }
  return { text: removed.length ? out.join(eol) + (finalNewline ? eol : '') : text, removed, unparseable: null };
}
