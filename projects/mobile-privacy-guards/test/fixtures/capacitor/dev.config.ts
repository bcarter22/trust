// SPDX-License-Identifier: MIT
// Fixture: a config left in live-reload mode, the mistake this check exists for.
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'example.recipes',
  webDir: 'dist',
  server: {
    'url': 'http://192.168.0.10:5173',
    cleartext: true,
    allowNavigation: ['recipes.example.invalid', '*.cdn.example.invalid'],
  },
};

export default config;
