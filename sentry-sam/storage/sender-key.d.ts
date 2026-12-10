// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Declaration only: the contract of `senderKey`, which storage/store.ts imports.
 *
 * The implementation (packages/core/src/engine/sender.ts in the private repository) is not
 * published: it reads the free-mail provider list that is part of Sentry Sam's detection data.
 * Written for the trust export (scripts/export-trust.mjs) so that store.ts can be read and
 * type-checked here without that list.
 *
 * What it does, exactly:
 *   - takes the sender's address as written in the email (`fromAddress`);
 *   - works out its registrable domain (the "example.com" part, using the public suffix list);
 *   - if that domain is a free-mail provider (for example gmail.com or yahoo.com) and the address
 *     has no sub-domain, returns the WHOLE address trimmed and lower-cased; store.ts then stores
 *     only a salted SHA-256 of it ("a:<hex>"), never the address itself;
 *   - otherwise returns the registrable domain alone ("example.com");
 *   - returns '' when no domain can be read.
 * It is pure: no storage, no network, no clock.
 */
export declare function senderKey(fromAddress: string): string;
