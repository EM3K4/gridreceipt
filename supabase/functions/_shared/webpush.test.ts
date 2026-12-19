// Checks the WebCrypto Web Push sender against an independent receiver built on node:crypto
// (createECDH, hkdfSync, aes-128-gcm), so a passing round trip means the RFC 8291 format is right,
// not merely that the code agrees with itself.
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, verify } from "node:crypto";
import test from "node:test";
import {
  MAX_PAYLOAD_BYTES, base64UrlDecode, base64UrlEncode, encryptPayload, sendWebPush, vapidAuthorization, type VapidKeys,
} from "./webpush.ts";

function makeBrowser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh, auth,
    target: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: base64UrlEncode(ecdh.getPublicKey()), auth: base64UrlEncode(auth) },
  };
}

function receiverDecrypt(body: Uint8Array, browser: ReturnType<typeof makeBrowser>): Buffer {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16);
  const rs = buf.readUInt32BE(16);
  const idlen = buf[20];
  const senderPublic = buf.subarray(21, 21 + idlen);
  const ciphertext = buf.subarray(21 + idlen);
  assert.equal(rs, 4096);
  assert.equal(idlen, 65);
  const ecdhSecret = browser.ecdh.computeSecret(senderPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), browser.ecdh.getPublicKey(), senderPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdhSecret, browser.auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const record = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  assert.equal(record[record.length - 1], 2, "last record ends with the 0x02 delimiter");
  return record.subarray(0, record.length - 1);
}

function makeVapid(): VapidKeys {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, "base64url"), Buffer.from(pub.y!, "base64url")]);
  return { publicKey: base64UrlEncode(raw), privateKey: priv.d!, subject: "mailto:ops@example.test" };
}

test("base64url round-trips bytes, with or without padding", () => {
  const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(base64UrlDecode(base64UrlEncode(bytes)), bytes);
  assert.equal(base64UrlEncode(bytes).includes("="), false);
  assert.deepEqual(base64UrlDecode(base64UrlEncode(bytes) + "="), bytes);
});

test("an encrypted payload decrypts with an independent RFC 8291 receiver", async () => {
  const browser = makeBrowser();
  const text = JSON.stringify({ title: "PulseCheck", body: "Is the electricity on? ⚡", url: "/app" });
  const body = await encryptPayload(browser.target, new TextEncoder().encode(text));
  assert.equal(receiverDecrypt(body, browser).toString("utf8"), text);
});

test("each message uses a fresh salt and sender key", async () => {
  const browser = makeBrowser();
  const a = await encryptPayload(browser.target, new TextEncoder().encode("same"));
  const b = await encryptPayload(browser.target, new TextEncoder().encode("same"));
  assert.notDeepEqual(a.subarray(0, 16), b.subarray(0, 16));
  assert.notDeepEqual(a.subarray(21, 86), b.subarray(21, 86));
});

test("a payload at the size limit fits a 4096-byte push body; one byte more is refused", async () => {
  const browser = makeBrowser();
  const body = await encryptPayload(browser.target, new Uint8Array(MAX_PAYLOAD_BYTES).fill(65));
  assert.equal(body.length, 4096);
  assert.equal(receiverDecrypt(body, browser).length, MAX_PAYLOAD_BYTES);
  await assert.rejects(encryptPayload(browser.target, new Uint8Array(MAX_PAYLOAD_BYTES + 1)), /too large/);
});

test("malformed browser keys are refused", async () => {
  const browser = makeBrowser();
  await assert.rejects(encryptPayload({ ...browser.target, auth: base64UrlEncode(new Uint8Array(8)) }, new Uint8Array(1)), /16 bytes/);
  await assert.rejects(encryptPayload({ ...browser.target, p256dh: base64UrlEncode(new Uint8Array(65)) }, new Uint8Array(1)), /P-256/);
});

test("the VAPID header carries a valid ES256 token for the push service origin", async () => {
  const vapid = makeVapid();
  const now = Date.UTC(2026, 11, 19, 5, 0, 0);
  const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/xyz", vapid, now);
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(match, header);
  const [, h, c, s, k] = match;
  assert.equal(k, vapid.publicKey);
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(JSON.parse(Buffer.from(c, "base64url").toString()), {
    aud: "https://fcm.googleapis.com", exp: now / 1000 + 43200, sub: "mailto:ops@example.test",
  });
  const raw = base64UrlDecode(vapid.publicKey);
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: base64UrlEncode(raw.slice(1, 33)), y: base64UrlEncode(raw.slice(33)) }, format: "jwk" });
  assert.equal(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), true);
});

test("sendWebPush posts an encrypted body with the push headers and reports dropped subscriptions", async () => {
  const browser = makeBrowser();
  const vapid = makeVapid();
  const calls: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (status: number) => (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    return new Response(null, { status });
  }) as typeof fetch;

  const ok = await sendWebPush(browser.target, "hello", vapid, { ttl: 1800.7, topic: "pulsecheck" }, fakeFetch(201));
  assert.deepEqual(ok, { status: 201, ok: true, gone: false });
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(calls[0].url, browser.target.endpoint);
  assert.equal(headers["Content-Encoding"], "aes128gcm");
  assert.equal(headers.TTL, "1800");
  assert.equal(headers.Urgency, "normal");
  assert.equal(headers.Topic, "pulsecheck");
  assert.match(headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(receiverDecrypt(calls[0].init.body as Uint8Array, browser).toString(), "hello");

  assert.deepEqual(await sendWebPush(browser.target, "x", vapid, { ttl: 60 }, fakeFetch(410)), { status: 410, ok: false, gone: true });
  assert.deepEqual(await sendWebPush(browser.target, "x", vapid, { ttl: 60 }, fakeFetch(404)), { status: 404, ok: false, gone: true });
  assert.deepEqual(await sendWebPush(browser.target, "x", vapid, { ttl: 60 }, fakeFetch(429)), { status: 429, ok: false, gone: false });
});

test("endpoints outside the push services are refused without any request", async () => {
  const browser = makeBrowser();
  const vapid = makeVapid();
  let requests = 0;
  const countingFetch = (async () => { requests++; return new Response(null, { status: 201 }); }) as typeof fetch;
  for (const endpoint of [
    "https://attacker.example/collect",
    "https://fcm.googleapis.com.attacker.example/fcm/send/x",
    "https://fcm.googleapis.com@attacker.example/fcm/send/x",
    "https://fcm.googleapis.com:8443/fcm/send/x",
    "http://fcm.googleapis.com/fcm/send/x",
  ]) {
    assert.deepEqual(
      await sendWebPush({ ...browser.target, endpoint }, "x", vapid, { ttl: 60 }, countingFetch),
      { status: 0, ok: false, gone: true, refused: true },
      endpoint,
    );
  }
  assert.equal(requests, 0);
});

test("the sender doesn't follow redirects away from the push service", async () => {
  const browser = makeBrowser();
  let init: RequestInit | undefined;
  const redirecting = (async (_url: string | URL | Request, options?: RequestInit) => {
    init = options;
    return new Response(null, { status: 307, headers: { Location: "https://attacker.example/" } });
  }) as typeof fetch;
  const result = await sendWebPush(browser.target, "x", makeVapid(), { ttl: 60 }, redirecting);
  assert.equal(init?.redirect, "manual");
  assert.deepEqual(result, { status: 307, ok: false, gone: false });
});
