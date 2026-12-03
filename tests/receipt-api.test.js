import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../server/app.js";
import { createStore } from "../server/store.js";
import { MAX_RECEIPT_BYTES, normalizeReceiptResult } from "../server/llm/receipt-rules.js";

// 이미지 형식 표시만 있는 테스트용 바이트입니다. Gemini 통신은 가짜 함수로 대체합니다.
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

async function start(t, llm) {
  const store = await createStore();
  const app = createApp({ store, llm });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  return {
    store,
    base,
    upload: (data = jpeg, mimeType = "image/jpeg") => fetch(`${base}/receipts/extract`, {
      method: "POST",
      headers: { "Content-Type": mimeType },
      body: data,
    }),
  };
}

test("영수증 API: 큰 이미지도 영수증 경로에서 받아 후보를 반환하고 데이터를 저장하지 않는다", async (t) => {
  const image = Buffer.alloc(150 * 1024);
  jpeg.copy(image);
  const receipt = normalizeReceiptResult({
    items: [{ name: "*우유", quantity: 1, unitPrice: 2000, lineAmount: 2000 }],
    adjustments: [],
    totalAmount: 2000,
  });
  let calls = 0;
  const { store, upload, base } = await start(t, {
    enabled: true,
    extractReceipt: async ({ data, mimeType }) => {
      calls += 1;
      assert.equal(mimeType, "image/jpeg");
      assert.deepEqual(data, image);
      return receipt;
    },
  });
  const before = store.get();
  const response = await upload(image);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), receipt);
  assert.equal(calls, 1);
  assert.deepEqual(store.get(), before);
  assert.equal((await fetch(`${base}/state`)).status, 200);
});

test("영수증 API: PNG도 지원하고 금액 불일치는 확인용 결과로 반환한다", async (t) => {
  const receipt = normalizeReceiptResult({
    items: [{ name: "당근", quantity: 1, unitPrice: 1000, lineAmount: 1000 }],
    adjustments: [],
    totalAmount: 2000,
  });
  const { upload } = await start(t, { enabled: true, extractReceipt: async () => receipt });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const response = await upload(png, "image/png");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).validation.difference, 1000);
});

test("영수증 API: WebP와 HEIC·HEIF도 받아 원본과 MIME을 클라이언트에 전달한다", async (t) => {
  const images = [
    { mimeType: "image/webp", data: Buffer.from("524946460c000000574542505650382000000000", "hex") },
    { mimeType: "image/heic", data: Buffer.from("000000186674797068656963000000006d69663168656963", "hex") },
    { mimeType: "image/heif", data: Buffer.from("00000018667479706d696631000000006d69663168656963", "hex") },
  ];
  const received = [];
  const receipt = normalizeReceiptResult({ items: [], adjustments: [], totalAmount: null });
  const { upload } = await start(t, {
    enabled: true,
    extractReceipt: async (image) => { received.push(image); return receipt; },
  });
  for (const image of images) {
    const response = await upload(image.data, image.mimeType);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), receipt);
  }
  assert.deepEqual(received, images);
});

test("영수증 API: 잘못된 형식, 빈 이미지와 잘못된 파일은 호출 전에 거부한다", async (t) => {
  let calls = 0;
  const { upload } = await start(t, {
    enabled: true,
    extractReceipt: async () => { calls += 1; return {}; },
  });
  assert.equal((await upload(Buffer.from("pdf"), "application/pdf")).status, 415);
  assert.equal((await upload(Buffer.alloc(0))).status, 400);
  assert.equal((await upload(Buffer.from("not jpeg"))).status, 400);
  assert.equal((await upload(jpeg, "image/png")).status, 400);
  assert.equal(calls, 0);
});

test("영수증 API: 5MB 초과는 JSON 오류 안내로 반환하고 LLM을 호출하지 않는다", async (t) => {
  let calls = 0;
  const { upload } = await start(t, {
    enabled: true,
    extractReceipt: async () => { calls += 1; return {}; },
  });
  const response = await upload(Buffer.alloc(MAX_RECEIPT_BYTES + 1));
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /5MB/);
  assert.equal(calls, 0);
});

test("영수증 API: 설정이 없으면 503과 안내를 반환한다", async (t) => {
  for (const llm of [undefined, { enabled: false }, { enabled: true }]) {
    const { upload } = await start(t, llm);
    const response = await upload();
    assert.equal(response.status, 503);
    assert.equal(typeof (await response.json()).error, "string");
  }
});

test("영수증 API: 인식 실패 후에도 정산과 냉장고 API를 사용할 수 있다", async (t) => {
  const { upload, base } = await start(t, { enabled: true, extractReceipt: async () => null });
  const response = await upload();
  assert.equal(response.status, 502);
  assert.equal(typeof (await response.json()).error, "string");
  const added = await fetch(`${base}/fridge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "두부" }),
  });
  assert.equal(added.status, 201);
  assert.equal((await fetch(`${base}/settlement`)).status, 200);
  assert.equal((await (await fetch(`${base}/fridge`)).json())[0].name, "두부");
});

test("영수증 API: 예기치 않은 LLM 예외도 일반 실패 안내로 반환한다", async (t) => {
  const { upload } = await start(t, {
    enabled: true,
    extractReceipt: async () => { throw new Error("내부 오류"); },
  });
  const response = await upload();
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.includes("내부 오류"), false);
});
