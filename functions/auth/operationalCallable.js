import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall as firebaseOnCall } from "firebase-functions/v2/https";

const sales = value => String(value || "").trim().toUpperCase() === "SALES";

export async function assertOperationalCaller(auth, db) {
  if (!auth?.uid) return;

  // Check the token and the current profile independently. An older token
  // cannot keep ordinary access after its account has become Sales.
  if (sales(auth.token?.role)) {
    throw new HttpsError("permission-denied", "This feature is not available to Sales accounts.");
  }
  const firestore = db ?? getFirestore();
  const profile = (await firestore.collection("users").doc(auth.uid).get()).data();
  if (!profile) {
    throw new HttpsError("permission-denied", "An iREPS account is required.");
  }
  // A recovered activation can enable Auth immediately before it marks Firestore
  // ACTIVE. Deny operational requests throughout that pending state.
  if (profile?.accountStatus === "PENDING" && profile.employment?.role === "ADM"
    && profile.onboarding?.mustChangePassword === true) {
    throw new HttpsError("permission-denied", "Complete first sign-in to continue.");
  }
  if (sales(profile?.employment?.role) || sales(profile?.profile?.employment?.role) || sales(profile?.role)) {
    throw new HttpsError("permission-denied", "This feature is not available to Sales accounts.");
  }
}

// Preserve the Firebase SDK decorators, App Check, runtime options and streaming
// signature. Talk To Us and the office setup handlers enforce their own scope.
export function onCall(options, method) {
  const handler = typeof options === "function" ? options : method;
  const guarded = async (request, response) => {
    await assertOperationalCaller(request.auth);
    return handler(request, response);
  };
  return typeof options === "function" ? firebaseOnCall(guarded) : firebaseOnCall(options, guarded);
}
