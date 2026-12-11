// SPDX-License-Identifier: MIT
// Fixture: a release-safe Capacitor config (no remote server, no cleartext, no outside navigation).
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'example.recipes',
  appName: 'Recipe Box',
  webDir: 'dist',
  // server: { url: 'http://192.168.0.10:5173' } is how live reload is set up: commented out for release
  server: { androidScheme: 'https', allowNavigation: [] },
};

export default config;
