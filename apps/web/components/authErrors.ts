// Maps Firebase Auth error codes to keys in messages "Auth.errors".
export function authErrorKey(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/email-already-in-use":
      return "emailInUse";
    case "auth/invalid-email":
      return "invalidEmail";
    case "auth/weak-password":
      return "weakPassword";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "invalidCredential";
    case "auth/too-many-requests":
      return "tooManyRequests";
    case "auth/network-request-failed":
      return "network";
    default:
      return "generic";
  }
}
