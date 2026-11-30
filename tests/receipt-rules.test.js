import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RECEIPT_BYTES,
  normalizeReceiptResult,
  validateReceiptImage,
} from "../server/llm/receipt-rules.js";

function sample() {
  return {
    items: [
      { name: " *재사용봉투 (20L) ", quantity: 2, unitPrice: 870, lineAmount: 1740 },
      { name: "사조 참치액", quantity: 2, unitPrice: 12980, lineAmount: 25960 },
    ],
    adjustments: [{ name: "1+1 할인", amount: -12980 }],
    totalAmount: 14720,
  };
}

test("영수증 계산: 별표를 정리하고 할인 포함 결제 금액을 대조한다", () => {
  const input = sample();
  const original = structuredClone(input);
  const result = normalizeReceiptResult(input);
  assert.equal(result.items[0].name, "재사용봉투 (20L)");
  assert.equal(result.items.length, 2); // 비식품도 사용자가 선택할 수 있도록 남깁니다.
  assert.deepEqual(result.validation, {
    itemsTotal: 27700,
    adjustmentsTotal: -12980,
    calculatedTotal: 14720,
    difference: 0,
    totalsMatch: true,
  });
  assert.deepEqual(input, original);
});

test("영수증 계산: 할인 합계 중복을 임의로 삭제하지 않고 금액 차이를 반환한다", () => {
  const input = sample();
  input.adjustments.push({ name: "에누리", amount: -12980 });
  const result = normalizeReceiptResult(input);
  assert.equal(result.adjustments.length, 2);
  assert.equal(result.validation.totalsMatch, false);
  assert.equal(result.validation.difference, 12980);
});

test("영수증 계산: 읽지 못한 금액은 null을 유지하고 합계 일치 판정도 보류한다", () => {
  const input = sample();
  input.items[0].lineAmount = null;
  const result = normalizeReceiptResult(input);
  assert.equal(result.items[0].lineAmount, null);
  assert.equal(result.validation.itemsTotal, null);
  assert.equal(result.validation.calculatedTotal, null);
  assert.equal(result.validation.totalsMatch, null);
  input.items[0].lineAmount = 1740;
  input.adjustments[0].amount = null;
  assert.equal(normalizeReceiptResult(input).validation.totalsMatch, null);
  input.adjustments = [];
  input.totalAmount = null;
  assert.equal(normalizeReceiptResult(input).validation.difference, null);
});

test("영수증 계산: 품목 없는 결과와 소수 수량도 처리한다", () => {
  assert.deepEqual(normalizeReceiptResult({ items: [], adjustments: [], totalAmount: null }).items, []);
  const input = sample();
  input.items[0].name = "＊ * 우유  1L";
  input.items[0].quantity = 0.5;
  const result = normalizeReceiptResult(input);
  assert.equal(result.items[0].name, "우유  1L");
  assert.equal(result.items[0].quantity, 0.5);
  input.items[0].quantity = null;
  assert.equal(normalizeReceiptResult(input).items[0].quantity, null);
});

test("영수증 계산: 잘못된 응답 형식, 이름, 수량, 금액을 거부한다", () => {
  for (const input of [null, {}, { items: [], adjustments: null }]) {
    assert.throws(() => normalizeReceiptResult(input), TypeError);
  }
  for (const field of ["quantity", "unitPrice", "lineAmount"]) {
    for (const value of [undefined, "100", NaN, Infinity, -1]) {
      const input = sample();
      input.items[0][field] = value;
      assert.throws(() => normalizeReceiptResult(input), TypeError);
    }
  }
  for (const name of ["", " ** ", null]) {
    const input = sample();
    input.items[0].name = name;
    assert.throws(() => normalizeReceiptResult(input), TypeError);
  }
  const input = sample();
  input.totalAmount = 1.5;
  assert.throws(() => normalizeReceiptResult(input), TypeError);
});

test("영수증 계산: 안전한 정수 범위를 넘는 합계는 거부한다", () => {
  const input = sample();
  input.items[0].lineAmount = Number.MAX_SAFE_INTEGER;
  assert.throws(() => normalizeReceiptResult(input), RangeError);
});

test("영수증 이미지: JPEG와 PNG 형식 표시를 확인한다", () => {
  validateReceiptImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg");
  validateReceiptImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png");
  assert.throws(() => validateReceiptImage(Buffer.from("text"), "image/jpeg"), TypeError);
  assert.throws(() => validateReceiptImage(Buffer.alloc(0), "image/png"), TypeError);
  assert.throws(() => validateReceiptImage(null, "image/png"), TypeError);
  assert.throws(() => validateReceiptImage(Buffer.from("text"), "application/pdf"), TypeError);
  assert.throws(() => validateReceiptImage(Buffer.alloc(MAX_RECEIPT_BYTES + 1), "image/png"), RangeError);
});

test("영수증 이미지: WebP, HEIC, HEIF 형식 표시도 확인한다", () => {
  const webp = Buffer.from("524946460c000000574542505650382000000000", "hex");
  const heic = Buffer.from("000000186674797068656963000000006d69663168656963", "hex");
  const heif = Buffer.from("00000018667479706d696631000000006d69663168656963", "hex");
  validateReceiptImage(webp, "image/webp");
  validateReceiptImage(heic, "image/heic");
  validateReceiptImage(heif, "image/heif");
  validateReceiptImage(heif, "image/heic"); // 공통 컨테이너 형식 식별자를 사용하는 파일
  assert.throws(() => validateReceiptImage(webp, "image/heic"), TypeError);
  assert.throws(() => validateReceiptImage(heic, "image/webp"), TypeError);
});

test("영수증 이미지: HEIF와 비슷한 동영상·AVIF 및 잘린 형식 정보는 거부한다", () => {
  const mp4 = Buffer.from("000000186674797069736f6d0000000069736f6d6d703432", "hex");
  const avif = Buffer.from("00000018667479706176696600000000617669666d696631", "hex");
  const short = Buffer.from("000000186674797068656963", "hex");
  for (const data of [mp4, avif, short]) {
    assert.throws(() => validateReceiptImage(data, "image/heic"), TypeError);
    assert.throws(() => validateReceiptImage(data, "image/heif"), TypeError);
  }
  assert.throws(() => validateReceiptImage(Buffer.from("RIFF"), "image/webp"), TypeError);
});
