/** A program without a keychain, as on a server. */
const none = async () => { throw new Error("there is no keychain"); };
Bun.secrets = { get: none, set: none, delete: none };
