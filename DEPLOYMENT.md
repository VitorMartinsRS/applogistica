# RepVendasApp deployment

The app is hosted by Firebase Hosting and accesses Firestore directly with the
Firebase Web SDK. Google sign-in is required. Firestore rules restrict access
to the verified account `rep.renatosilva.vendas@gmail.com`; no Cloud Run
service, service-account key, or Google Cloud CLI is needed.

## One-time Firebase setup

1. In Firebase Console for project `repvendasapp`, create the Firestore
   database if it does not exist.
2. In Authentication > Sign-in method, enable the **Google** provider.
3. Add `repvendasapp.web.app` and `repvendasapp.firebaseapp.com` to
   Authentication's authorized domains if they are not already listed.
4. Install and authenticate the Firebase CLI:

   ```powershell
   npm install --global firebase-tools
   firebase login
   ```

## Deploy

From the project directory:

```powershell
firebase deploy --only firestore:rules,hosting --project repvendasapp
```

The deployed rules grant read/write access only to the three RepVendasApp data
collections and only to the verified Google account listed above. Deploying
`firestore.rules` replaces the project's current Firestore rules; merge any
rules needed by other apps that share this database before deploying.
