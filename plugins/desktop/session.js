/** The session of this window, in the keychain of the system, so it is still open the next time. */
const SERVICE = "guri desktop";

/**
 * @param {{ get: Function, set: Function, delete: Function }} secrets Bun.secrets
 * @param {string} gateway each one has its own
 */
export function createSession(secrets, gateway) {
  const place = { service: SERVICE, name: gateway };

  /** Without a keychain the window works, and asks for the password each time. */
  const attempt = (what) => what().catch((error) => console.error(`the keychain: ${error.message}`));

  return {
    read: () => attempt(() => secrets.get(place)),
    keep: (token) => attempt(() => secrets.set({ ...place, value: token })),
    forget: () => attempt(() => secrets.delete(place)),
  };
}
