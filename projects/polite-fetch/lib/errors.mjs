// SPDX-License-Identifier: MIT

/** A request that polite-fetch refused to make. Nothing was sent to `url`. */
export class PoliteFetchBlocked extends Error {
  /**
   * @param {{ url: string, host: string, rule: string | null, reason: string, retryAt?: number }} info
   */
  constructor({ url, host, rule, reason, retryAt }) {
    super(`polite-fetch: not fetching ${url} (${reason}${rule ? `: ${rule}` : ''})`);
    this.name = 'PoliteFetchBlocked';
    this.url = url;
    this.host = host;
    this.rule = rule;
    /** 'disallowed' | 'robots-unreachable' | 'host-paused' | 'scheme' */
    this.reason = reason;
    if (retryAt !== undefined) this.retryAt = retryAt;
  }
}

/** Bad options: polite-fetch will not start. */
export class PoliteFetchConfigError extends TypeError {
  constructor(message) {
    super(`polite-fetch: ${message}`);
    this.name = 'PoliteFetchConfigError';
  }
}
