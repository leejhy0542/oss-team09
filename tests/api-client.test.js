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

test("프런트 API: 현재 방 코드를 데이터 요청 헤더에 포함한다", async () => {
  const originalFetch = globalThis.fetch;
  let requestOptions;
  globalThis.fetch = async (_url, options) => {
    requestOptions = options;
    return Response.json({ members: [] });
  };
  api.setRoomCode("ABC123");
  try {
    await api.getState();
    assert.equal(requestOptions.headers["X-Room-Code"], "ABC123");
  } finally {
    api.setRoomCode("");
    globalThis.fetch = originalFetch;
  }
});

test("프런트 API: 장보기 구매 상태를 방 코드와 함께 PATCH하고 실패를 전달한다", async () => {
  const originalFetch = globalThis.fetch;
  api.setRoomCode("ABC123");
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "/api/shopping-list/a%2Fb");
      assert.equal(options.method, "PATCH");
      assert.equal(options.headers["X-Room-Code"], "ABC123");
      assert.equal(options.headers["Content-Type"], "application/json");
      assert.deepEqual(JSON.parse(options.body), { completed: false });
      return Response.json({ id: "a/b", completed: false });
    };
    assert.deepEqual(await api.setShoppingItemCompleted("a/b", false), { id: "a/b", completed: false });
    globalThis.fetch = async () => Response.json({ error: "품목을 찾을 수 없습니다." }, { status: 404 });
    await assert.rejects(api.setShoppingItemCompleted("a/b", true), { status: 404 });
  } finally {
    api.setRoomCode("");
    globalThis.fetch = originalFetch;
  }
});
