import assert from "node:assert/strict";
import { test } from "node:test";

import { loginPath, safeNextPath } from "./login-next";

const PATH = "/number-invite/Xk7f2QdemoDemoDemo0000";

test("ナンバーの招待リンクだけ、ログインのあとに戻る", () => {
  assert.equal(safeNextPath(PATH), PATH);
  assert.equal(loginPath(PATH), `/login?next=${encodeURIComponent(PATH)}`);
});

test("ほかの画面・外のサイト・形の違うものへは戻さない", () => {
  for (const value of [
    "/",
    "/admin",
    "//evil.example.com",
    "https://evil.example.com/number-invite/Xk7f2QdemoDemoDemo0000",
    `//evil.example.com${PATH}`,
    `${PATH}/../../admin`,
    `${PATH}?x=1`,
    `${PATH}\n`,
    "/number-invite/short",
    undefined,
    null,
    [PATH],
  ]) {
    assert.equal(safeNextPath(value), null, String(value));
  }
  assert.equal(loginPath("/admin"), "/login");
});
