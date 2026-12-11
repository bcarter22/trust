// SPDX-License-Identifier: MIT
// Per-host scheduling: at most `maxConcurrency` requests in flight to a host, and each request starts
// at least `delayMs()` after the previous one to that host started. The delay is read when the next
// start is decided, so a Crawl-delay learned from robots.txt applies straight away (including between
// the robots.txt request and the first page). A host can also be paused until a time (Retry-After).

export class HostQueue {
  /** @param {{ maxConcurrency: number, now?: () => number }} opts */
  constructor({ maxConcurrency, now = () => Date.now() }) {
    this.maxConcurrency = maxConcurrency;
    this.now = now;
    /** @type {Map<string, { active: number, lastStart: number, delayMs: () => number, pausedUntil: number, waiting: (() => void)[], timer: any }>} */
    this.hosts = new Map();
  }

  state(host) {
    let s = this.hosts.get(host);
    if (!s) {
      s = { active: 0, lastStart: -Infinity, delayMs: () => 0, pausedUntil: 0, waiting: [], timer: null };
      this.hosts.set(host, s);
    }
    return s;
  }

  /** Pause a host until `until` (ms since epoch). Never shortens an existing pause. */
  pause(host, until) {
    const s = this.state(host);
    s.pausedUntil = Math.max(s.pausedUntil, until);
  }

  pausedUntil(host) {
    return this.hosts.get(host)?.pausedUntil ?? 0;
  }

  /**
   * Wait for a slot on `host`. Returns a release function.
   * @param {string} host
   * @param {() => number} delayMs
   */
  acquire(host, delayMs) {
    const s = this.state(host);
    s.delayMs = delayMs;
    return new Promise((resolve) => {
      s.waiting.push(() => {
        s.active++;
        s.lastStart = this.now();
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          s.active--;
          this.pump(host);
        });
      });
      this.pump(host);
    });
  }

  pump(host) {
    const s = this.state(host);
    if (s.timer || !s.waiting.length || s.active >= this.maxConcurrency) return;
    const wait = Math.max(s.lastStart + s.delayMs(), s.pausedUntil) - this.now();
    if (wait > 0) {
      s.timer = setTimeout(() => {
        s.timer = null;
        this.pump(host);
      }, wait);
      return;
    }
    s.waiting.shift()();
    this.pump(host);
  }
}
