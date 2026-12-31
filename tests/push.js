/** The browser of a Web Push, which reads what the gateway sends: the other end of plugins/wui/push.js, written apart from it. */
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";

export function createReader(privateKey, auth = "BTBZMqHH6r4Tts7J_aSIgg") {
  const pair = createECDH("prime256v1");
  if (privateKey) pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
  else pair.generateKeys();
  const derive = (secret, salt, info, length) => Buffer.from(hkdfSync("sha256", secret, salt, info, length));
  return {
    keys: { p256dh: pair.getPublicKey("base64url"), auth },
    read(body) {
      const bytes = Buffer.from(body);
      const [salt, theirs, sealed] = [bytes.subarray(0, 16), bytes.subarray(21, 86), bytes.subarray(86)];
      const secret = derive(pair.computeSecret(theirs), Buffer.from(auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), pair.getPublicKey(), theirs]), 32);
      const open = createDecipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
      open.setAuthTag(sealed.subarray(-16));
      return Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]).toString().replace(/\x02$/, "");
    },
  };
}
