# Firestore rules (user action, 1 minute)
1. Firebase Console -> your MyCloudHub project -> Firestore Database -> Rules tab.
2. Paste the contents of `firestore.rules` (deny-all) and Publish.
The app itself uses the Admin SDK on the server, so deny-all breaks nothing.
