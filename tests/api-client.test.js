import assert from "node:assert/strict";
import test from "node:test";
import { api } from "../api.js";

test("프론트 API: 영수증 이미지를 원본 바이너리로 보내고 결과를 반환한다", async () => {
  const originalFetch = globalThis.fetch;
  const file = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
  let requestUrl;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return Response.json({ totalAmount: 2700 });
  };
  try {
    assert.deepEqual(await api.extractReceipt(file), { totalAmount: 2700 });
    assert.equal(requestUrl, "/api/receipts/extract");
    assert.equal(requestOptions.method, "POST");
    assert.equal(requestOptions.headers["Content-Type"], "image/jpeg");
    assert.deepEqual(new Uint8Array(await requestOptions.body.arrayBuffer()), new Uint8Array([0xff, 0xd8, 0xff]));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("프론트 API: 영수증 추출 오류를 서버 메시지로 전달한다", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(
    { error: "영수증 인식 서비스를 현재 이용할 수 없습니다." },
    { status: 503 },
  );
  try {
    await assert.rejects(
      api.extractReceipt(new Blob(["image"], { type: "image/png" })),
      /영수증 인식 서비스를 현재 이용할 수 없습니다/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
