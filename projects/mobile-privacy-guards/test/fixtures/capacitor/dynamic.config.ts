// SPDX-License-Identifier: MIT
// Fixture: server settings chosen by code at build time; the check cannot prove the release value.
import type { CapacitorConfig } from '@capacitor/cli';

const live = process.env.LIVE_RELOAD === '1';
const config: CapacitorConfig = {
  appId: 'example.recipes',
  webDir: 'dist',
  server: { url: live ? 'http://192.168.0.10:5173' : undefined, cleartext: live },
};

export default config;
