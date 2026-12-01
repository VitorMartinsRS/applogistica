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

Client creation rejects a duplicate CPF/CNPJ. If either record has no
document, it compares normalized name, city, and company instead.

Deleting a client from its company or city list also deletes visits and visit history
linked to that name. Deletion is blocked when another client has the same name,
because legacy visits are associated by name rather than by client ID.
