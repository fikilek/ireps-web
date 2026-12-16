import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

const signInErrors = new Set([
  "auth/invalid-credential",
  "auth/invalid-login-credentials",
  "auth/user-disabled",
  "auth/user-not-found",
  "auth/wrong-password",
]);

export async function beginOfficeInvitation(error, email, password) {
  if (!signInErrors.has(error?.code)) throw error;
  const { data } = await httpsCallable(functions, "beginOfficeInvitationSetup")({
    email,
    oneTimePassword: password,
  });
  if (!data?.setupToken) throw error;
  return { email, setupToken: data.setupToken };
}

export async function finishOfficeInvitation(setup, newPassword) {
  const { data } = await httpsCallable(functions, "completeOfficeInvitationSetup")({
    ...setup,
    newPassword,
  });
  if (!data?.activated) throw new Error("Activation could not be confirmed.");
}
