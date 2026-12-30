import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { isValidApiKey } from "@/lib/api-key";
import { sheetApiKey } from "@/lib/env";

const KEY = "test-key-0123456789abcdefghijklmnop";
const request = (authorization?: string, url = "https://example.com/api/sheet/schedule") =>
  new Request(url, { headers: authorization === undefined ? {} : { authorization } });

afterEach(() => {
  delete process.env.SHEET_API_KEY;
});

test("合っている鍵だけを通す", () => {
  assert.equal(isValidApiKey(request(`Bearer ${KEY}`), KEY), true);
  assert.equal(isValidApiKey(request(`bearer ${KEY}`), KEY), true);
});

test("鍵が無い・違う・形が違うときは通さない", () => {
  for (const header of [
    undefined,
    "",
    "Bearer",
    "Bearer ",
    KEY,
    `Basic ${KEY}`,
    `Bearer ${KEY}x`,
    `Bearer ${KEY.slice(0, -1)}`,
    `Bearer ${KEY} ${KEY}`,
  ]) {
    assert.equal(isValidApiKey(request(header), KEY), false, String(header));
  }
});

test("URL に付けた鍵は受け付けない", () => {
  const url = `https://example.com/api/sheet/schedule?key=${KEY}&secret=${KEY}`;
  assert.equal(isValidApiKey(request(undefined, url), KEY), false);
});

test("サーバーに鍵が無ければ、何を送っても通さない", () => {
  assert.equal(isValidApiKey(request("Bearer undefined"), undefined), false);
  assert.equal(isValidApiKey(request("Bearer "), ""), false);
});

test("32文字より短い鍵は、設定していないのと同じ", () => {
  assert.equal(sheetApiKey(), undefined);
  process.env.SHEET_API_KEY = "short";
  assert.equal(sheetApiKey(), undefined);
  process.env.SHEET_API_KEY = "x".repeat(31);
  assert.equal(sheetApiKey(), undefined);
  process.env.SHEET_API_KEY = " ".repeat(40);
  assert.equal(sheetApiKey(), undefined);
  process.env.SHEET_API_KEY = "x".repeat(32);
  assert.equal(sheetApiKey(), "x".repeat(32));
  process.env.SHEET_API_KEY = ` ${KEY}\n`;
  assert.equal(sheetApiKey(), KEY);
});
