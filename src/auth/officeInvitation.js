import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

export async function finishOfficeInvitation(setupToken, newPassword) {
  const { data } = await httpsCallable(functions, "completeOfficeInvitationSetup")({
    setupToken,
    newPassword,
  });
  if (!data?.activated) throw new Error("Activation could not be confirmed.");
}
