import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mycloudhub.app',
  appName: 'MyCloudHub',
  webDir: 'dist',
  server: {
    // Load the live site so the APK always runs the latest version and
    // login cookies / Drive OAuth work on the same origin.
    url: 'https://my-cloud-hub.vercel.app',
    androidScheme: 'https',
    allowNavigation: ['accounts.google.com', '*.google.com'],
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;

