import type { CapacitorConfig } from '@capacitor/cli';

// Native shells (iOS + Android) wrap the same web build. Platforms are added in Phase 2
// (`npx cap add ios` / `npx cap add android`) together with the GPS, SMS and network plugins.
const config: CapacitorConfig = {
  appId: 'com.offgridsure.app',
  appName: 'OffgridSure',
  webDir: 'dist',
};

export default config;
