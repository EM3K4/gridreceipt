// Minimal Web Push sender built only on WebCrypto, so it runs unchanged in Supabase Edge Functions
// (Deno) and in Node's test runner. Implements payload encryption (RFC 8291, aes128gcm per
// RFC 8188) and VAPID authentication (RFC 8292).

import { isAllowedPushEndpoint } from "./pushEndpoint.ts";

export interface PushTarget {
  endpoint: string;
  /** The browser's P-256 public key, base64url (65 bytes uncompressed). */
  p256dh: string;
  /** The browser's 16-byte auth secret, base64url. */
  auth: string;
}

export interface VapidKeys {
  /** Uncompressed P-256 public key, base64url (65 bytes). Also given to browsers when subscribing. */
  publicKey: string;
  /** P-256 private scalar, base64url (32 bytes). Server-side secret. */
  privateKey: string;
  /** A mailto: or https: contact the push services can reach. */
  subject: string;
}

export interface SendOptions {
  /** Seconds the push service may hold the message for an offline browser. */
  ttl: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  /** Replaces an undelivered earlier message with the same topic (base64url, at most 32 chars). */
  topic?: string;
}

export interface SendResult {
  status: number;
  ok: boolean;
  /** The push service says the subscription no longer exists, or it isn't a push service; delete it. */
  gone: boolean;
  /** Not sent because the endpoint isn't a known push service. */
  refused?: boolean;
}

const encoder = new TextEncoder();
const RECORD_SIZE = 4096;
/** Push services accept 4096-byte bodies: minus the 86-byte header, 16-byte tag and 1-byte delimiter. */
export const MAX_PAYLOAD_BYTES = 3993;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const normalized = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data));
}

function assertPublicKey(bytes: Uint8Array, label: string) {
  if (bytes.length !== 65 || bytes[0] !== 0x04) throw new Error(`${label} must be an uncompressed P-256 public key`);
}

/** Derives the content key and nonce from the ECDH secret, as both sender and receiver do (RFC 8291 §3.4). */
export async function deriveContentKeys(
  ecdhSecret: Uint8Array<ArrayBuffer>, authSecret: Uint8Array<ArrayBuffer>,
  receiverPublic: Uint8Array, senderPublic: Uint8Array, salt: Uint8Array<ArrayBuffer>,
) {
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concatBytes(encoder.encode("WebPush: info\0"), receiverPublic, senderPublic, new Uint8Array([1]));
  const ikm = await hmac(prkKey, keyInfo);
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concatBytes(encoder.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concatBytes(encoder.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  return { cek, nonce };
}

/** Encrypts one push message body for a subscription (a single aes128gcm record). */
export async function encryptPayload(
  target: Pick<PushTarget, "p256dh" | "auth">,
  plaintext: Uint8Array,
  fixed?: { salt?: Uint8Array<ArrayBuffer>; senderKeys?: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  if (plaintext.length > MAX_PAYLOAD_BYTES) throw new Error("push payload is too large");
  const receiverPublic = base64UrlDecode(target.p256dh);
  assertPublicKey(receiverPublic, "p256dh");
  const authSecret = base64UrlDecode(target.auth);
  if (authSecret.length !== 16) throw new Error("auth must be 16 bytes");

  const senderKeys = fixed?.senderKeys
    ?? (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", senderKeys.publicKey));
  const receiverKey = await crypto.subtle.importKey("raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiverKey }, senderKeys.privateKey, 256));
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));

  const { cek, nonce } = await deriveContentKeys(ecdhSecret, authSecret, receiverPublic, senderPublic, salt);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concatBytes(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record));

  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = senderPublic.length;
  header.set(senderPublic, 21);
  return concatBytes(header, ciphertext);
}

async function importVapidPrivateKey(keys: VapidKeys) {
  const publicBytes = base64UrlDecode(keys.publicKey);
  assertPublicKey(publicBytes, "VAPID public key");
  const d = base64UrlDecode(keys.privateKey);
  if (d.length !== 32) throw new Error("VAPID private key must be 32 bytes");
  const jwk: JsonWebKey = {
    kty: "EC", crv: "P-256", ext: false,
    x: base64UrlEncode(publicBytes.slice(1, 33)),
    y: base64UrlEncode(publicBytes.slice(33, 65)),
    d: base64UrlEncode(d),
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** The Authorization header value for one push service origin (valid for 12 hours). */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, nowMs = Date.now()): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(encoder.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + 12 * 60 * 60,
    sub: keys.subject,
  })));
  const signingInput = `${header}.${claims}`;
  const key = await importVapidPrivateKey(keys);
  // WebCrypto returns the raw r||s signature, which is the form JWS ES256 uses.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signingInput)));
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

/**
 * Encrypts and sends one message. Never throws for an HTTP failure; network errors do throw.
 * Endpoints outside the known push services are refused without any request, and redirects are
 * not followed, so a stored subscription can't make the sender contact another server.
 */
export async function sendWebPush(
  target: PushTarget, payload: string, keys: VapidKeys, options: SendOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  if (!isAllowedPushEndpoint(target.endpoint)) return { status: 0, ok: false, gone: true, refused: true };
  const body = await encryptPayload(target, encoder.encode(payload));
  const headers: Record<string, string> = {
    Authorization: await vapidAuthorization(target.endpoint, keys),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(Math.max(0, Math.floor(options.ttl))),
    Urgency: options.urgency ?? "normal",
  };
  if (options.topic) headers.Topic = options.topic;
  const response = await fetchImpl(target.endpoint, { method: "POST", headers, body, redirect: "manual" });
  await response.body?.cancel();
  return { status: response.status, ok: response.status >= 200 && response.status < 300, gone: response.status === 404 || response.status === 410 };
}
