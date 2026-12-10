// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Build flag for the FREE EARLY-ACCESS build (`npm run release:early-access`, SAM_EARLY_ACCESS=1,
 * written to .output-early-access/; docs/decisions/2026-12-10-early-access.md).
 *
 * true:  every feature is on for everyone; no trial, no key entry, nothing about buying. The build
 *        records `sam.earlyAccess` so a later paid build can start its free trial fairly.
 * false: every other build (vitest.config.ts sets false; tests of the early-access paths call the
 *        pure functions directly).
 */
declare const __SAM_EARLY_ACCESS__: boolean;
/**
 * This build's date, YYYY-MM-DD (UTC). Set by wxt.config.ts from SAM_BUILD_DATE, else from the
 * HEAD commit's date, so a rebuild of the same commit is byte-identical. A licence key turns the
 * extras on for builds dated on or before its updatesUntil.
 */
declare const __SAM_BUILD_DATE__: string;
/** The licence PUBLIC key line from packages/license/public-key.txt (the placeholder until the owner sets it). */
declare const __SAM_LICENSE_PUBLIC_KEY__: string;
