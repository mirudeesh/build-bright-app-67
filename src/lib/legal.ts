export const CURRENT_TERMS_VERSION = "2026-12-25";
export const COPYRIGHT_OWNER = "Mirudeesh";
export const BRAND_NAME = "Liqueno";
export const CONTACT_EMAIL = "liqueno.ai@gmail.com";

const TERMS_STORAGE_PREFIX = "liqueno_terms_accepted_v1_";

export function getLocalTermsAccepted(uid: string): boolean {
  try {
    return localStorage.getItem(`${TERMS_STORAGE_PREFIX}${uid}`) === CURRENT_TERMS_VERSION;
  } catch {
    return false;
  }
}

export function setLocalTermsAccepted(uid: string, accepted: boolean): void {
  try {
    if (accepted) {
      localStorage.setItem(`${TERMS_STORAGE_PREFIX}${uid}`, CURRENT_TERMS_VERSION);
    } else {
      localStorage.removeItem(`${TERMS_STORAGE_PREFIX}${uid}`);
    }
  } catch {
    // Ignore storage errors
  }
}
