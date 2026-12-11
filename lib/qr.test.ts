import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { QR_MAX_BYTES, recoveryQrMatrix, recoveryQrSvg } from "./qr";

test("再登録QRは Version 6-L・Byte mode・mask 0 の参照行列に一致する", () => {
  const sample = `https://example.com/recover?token=${"Ab0_".repeat(10)}AAA`;
  const matrix = recoveryQrMatrix(sample);
  assert.equal(matrix.length, 41);
  assert.ok(matrix.every((row) => row.length === 41));
  // 独立したQR実装で生成した 0/1 行列のSHA-256。
  const digest = createHash("sha256").update(Uint8Array.from(matrix.flat(), Number)).digest("hex");
  assert.equal(digest, "4e106fa9ac65e23f41155d5890321c6b0fcf23639cc839407fc5edd472cb33a1");
  assert.equal(recoveryQrSvg(sample).size, 49);
});

test("再登録QRの入力上限は文字数ではなくUTF-8バイト数", () => {
  assert.doesNotThrow(() => recoveryQrMatrix("a".repeat(QR_MAX_BYTES)));
  assert.throws(() => recoveryQrMatrix("あ".repeat(45)), RangeError);
});
