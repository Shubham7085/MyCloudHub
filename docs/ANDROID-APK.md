# MyCloudHub Android APK
- Capacitor shell (com.mycloudhub.app) loading https://my-cloud-hub.vercel.app — always latest, login/Drive OAuth same-origin.
- Permissions: Internet, Notifications, Photos/Videos media (for upload picker + future auto-backup).
- Build: GitHub Actions "Build Android APK" on push to main / manual dispatch -> artifact MyCloudHub-APK (app-debug.apk). Install: download artifact zip, extract APK, allow "install unknown apps".
- Debug-signed for direct install; Play Store needs release signing + $25 account (not done).
## Auto-backup plan (phase 2)
1. Native plugin/WorkManager periodic scan of MediaStore (images/videos) with Wi-Fi/charging constraints.
2. Needs a device token API on the server (app login -> token stored in Keystore) so background uploads authenticate without cookies.
3. Upload via existing Drive resumable session endpoint; dedupe by MediaStore id + size; foreground-service notification with progress.
