const { applicationDefault, cert, getApps, initializeApp } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const env = require('../config/env');

let firebaseApp;

const hasApplicationDefaultCredentials = () =>
  Boolean(
    env.firebase.credentialsPath ||
    process.env.K_SERVICE ||
    process.env.GAE_ENV ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT
  );

const isFirebaseConfigured = () => {
  const { projectId, clientEmail, privateKey } = env.firebase;
  const hasServiceAccount = Boolean(projectId && clientEmail && privateKey);
  return hasServiceAccount || hasApplicationDefaultCredentials();
};

const getFirebaseMessaging = () => {
  if (!isFirebaseConfigured()) return null;
  if (!firebaseApp) {
    const { projectId, clientEmail, privateKey } = env.firebase;
    const hasServiceAccount = Boolean(projectId && clientEmail && privateKey);
    const options = hasServiceAccount
      ? { credential: cert({ projectId, clientEmail, privateKey }), projectId }
      : { credential: applicationDefault(), projectId };
    firebaseApp = getApps().find((app) => app.name === 'owl-dee-way-fcm') || initializeApp(options, 'owl-dee-way-fcm');
  }
  return getMessaging(firebaseApp);
};

module.exports = { getFirebaseMessaging, isFirebaseConfigured };
