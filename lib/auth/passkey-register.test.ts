import assert from "node:assert/strict";
import { test } from "node:test";

import { base64UrlToBytes, bytesToBase64Url, withUserName } from "./passkey-register";

test("base64url を行き来できる", () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  const text = bytesToBase64Url(bytes);
  assert.equal(/[+/=]/.test(text), false);
  assert.deepEqual([...base64UrlToBytes(text)], [...bytes]);
});

test("パスキーの名前をユーザーIDにし、user.id は変えない", () => {
  const options = {
    challenge: "abc",
    user: { id: "dXNlcg", name: "u_6e8f9156ecc9cfcc@noemail.example.com", displayName: "" },
  };
  const named = withUserName(options, "25BREAKはる");
  assert.equal(named.user.name, "25BREAKはる");
  assert.equal(named.user.displayName, "25BREAKはる");
  assert.equal(named.user.id, "dXNlcg");
});

test("ユーザーIDを引けなくても、ダミーメールのままにはしない", () => {
  const options = {
    challenge: "abc",
    user: { id: "dXNlcg", name: "u_6e8f9156ecc9cfcc@noemail.example.com", displayName: "u_6e8f9156ecc9cfcc@noemail.example.com" },
  };
  const named = withUserName(options, null);
  assert.equal(named.user.name, "Final Flash");
  assert.equal(named.user.displayName, "Final Flash");
  assert.equal(named.user.id, "dXNlcg");
  const plain = { challenge: "abc", user: { id: "dXNlcg", name: "someone", displayName: "someone" } };
  assert.equal(withUserName(plain, null), plain);
});
