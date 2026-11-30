import { Platform } from 'react-native';
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { getAuth, GoogleAuthProvider, signInWithCredential, signOut } from '@react-native-firebase/auth';

/** Public web OAuth client. Firebase accepts its ID tokens for this Android app. */
export const GOOGLE_WEB_CLIENT_ID =
  '1070672346366-fg1kgtlvlants610qge1fl3ljnror0q4.apps.googleusercontent.com';

export const GOOGLE_PASSWORD_ACCOUNT_MESSAGE =
  'This email has a password account. Sign in with your password or reset it via Forgot password, then you can also use Google.';

export class GoogleSignInCancelled extends Error {
  constructor() {
    super('Google sign-in cancelled');
    this.name = 'GoogleSignInCancelled';
  }
}

GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });

export function googleSignInMessage(error: unknown): string | null {
  if (error instanceof GoogleSignInCancelled) return null;
  if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) return null;
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (detail === 'password_account') return GOOGLE_PASSWORD_ACCOUNT_MESSAGE;
  if (typeof detail === 'string' && detail) return detail;
  if (error instanceof Error && error.message) return error.message;
  return 'Google sign-in failed';
}

/** Google account picker, then a Firebase ID token for POST /api/auth/firebase. */
export async function googleFirebaseIdToken(): Promise<string> {
  if (Platform.OS === 'android') {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
  let response;
  try {
    response = await GoogleSignin.signIn();
  } catch (error) {
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new GoogleSignInCancelled();
    }
    throw error;
  }
  if (!isSuccessResponse(response)) {
    throw new GoogleSignInCancelled();
  }
  const googleIdToken = response.data.idToken;
  if (!googleIdToken) {
    throw new Error('Google did not return an ID token');
  }
  const credential = GoogleAuthProvider.credential(googleIdToken);
  const signedIn = await signInWithCredential(getAuth(), credential);
  return signedIn.user.getIdToken();
}

export async function signOutGoogleAndFirebase(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // No Google session is still a signed-out app.
  }
  try {
    const auth = getAuth();
    if (auth.currentUser) {
      await signOut(auth);
    }
  } catch {
    // Firebase may not have a user yet.
  }
}
