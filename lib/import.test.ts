import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCsv } from "./csv";
import { parseImageNumber } from "./import";

test("何枚目かの書き方の揺れを読む (v1.85)", () => {
  assert.equal(parseImageNumber("2"), 2);
  assert.equal(parseImageNumber("２枚目"), 2);
  assert.equal(parseImageNumber(""), null);
  assert.equal(parseImageNumber("0"), null);
  assert.equal(parseImageNumber("上"), null);
});

test("image 列はあっても無くても読める。知らない列があればファイルごとエラー", () => {
  const withImage = parseCsv("a.csv", "date,start,end,room,image\n2027-01-06,18:00,21:10,スタジオ101,2\n");
  assert.equal(withImage.error, null);
  assert.equal(withImage.rows[0].image, 2);

  const without = parseCsv("b.csv", "date,start,end,room\n2027-01-06,18:00,21:10,スタジオ101\n");
  assert.equal(without.error, null);
  assert.equal(without.rows[0].image, null);

  assert.notEqual(parseCsv("c.csv", "date,start,end,room,memo\n").error, null);
  assert.notEqual(parseCsv("d.csv", "date,start,room,image\n").error, null);
});
