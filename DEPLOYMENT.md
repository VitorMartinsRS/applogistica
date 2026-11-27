# RepVendasApp deployment

The web app is served by Firebase Hosting. Its Python API runs on Cloud Run and
uses the existing Firestore collections through `backend.py`. The browser
creates a Firebase anonymous-auth session automatically; no email or Google
account is required.

## One-time Firebase setup

1. In Firebase Console for project `repvendasapp`, create the Firestore
   database if it does not exist.
2. In Authentication > Sign-in method, enable the **Anonymous** provider.
3. Add the Hosting domain to Authentication's authorized domains if it is not
   already listed.
4. Install and authenticate the Firebase CLI and Google Cloud CLI:

   ```powershell
   npm install --global firebase-tools
   firebase login
   gcloud auth login
   gcloud config set project repvendasapp
   ```

5. Enable the APIs used for the API build and hosting:

   ```powershell
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com `
     artifactregistry.googleapis.com firestore.googleapis.com iam.googleapis.com `
     --project repvendasapp
   ```

6. Create a runtime service account and grant Firestore access:

   ```powershell
   gcloud iam service-accounts create repvendas-api
   gcloud projects add-iam-policy-binding repvendasapp `
     --member="serviceAccount:repvendas-api@repvendasapp.iam.gserviceaccount.com" `
     --role="roles/datastore.user"
   ```

## Deploy

```powershell
gcloud run deploy repvendas-api `
  --source . `
  --project repvendasapp `
  --region southamerica-east1 `
  --service-account repvendas-api@repvendasapp.iam.gserviceaccount.com `
  --allow-unauthenticated `
  --set-env-vars "FIREBASE_PROJECT_ID=repvendasapp"

firebase deploy --only firestore:rules,hosting --project repvendasapp
```

Cloud Run's public invoker permission is needed for Firebase Hosting rewrites;
the API itself still rejects requests without a valid Firebase ID token from
Firebase anonymous authentication. Its health endpoint exposes no customer
data. Anonymous authentication does not restrict who can use the app: anyone
who can reach the Hosting URL can read and modify its data. Keep Hosting access
restricted or choose a stronger sign-in/access-control policy if that is not
acceptable.
Firestore client SDK access is denied by `firestore.rules`; the Python Admin
SDK accesses Firestore using the Cloud Run service account, not a downloaded
service-account JSON key.

The project must have billing enabled and the Cloud Run, Cloud Build,
Artifact Registry, Firestore, and Firebase Hosting services available.
Deploying `firestore.rules` replaces the project's current Firestore rules. If
the database also serves other apps, merge their required rules before deploy.
