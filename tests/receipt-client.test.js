import assert from "node:assert/strict";
import test from "node:test";
import { createLlmClient } from "../server/llm/llm-client.js";

// 실제 키나 사진을 전송하지 않고, 가짜 통신 함수로 요청과 응답을 확인합니다.
const image = { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), mimeType: "image/jpeg" };
const receipt = {
  items: [{ name: "*우유  1L", quantity: 2, unitPrice: 2700, lineAmount: 5400 }],
  adjustments: [{ name: "50% 할인", amount: -2700 }],
  totalAmount: 2700,
};

function makeClient(fetchImpl, options = {}) {
  return createLlmClient({ apiKey: "test-key", model: "test-model", fetchImpl, ...options });
}

function reply(text = JSON.stringify(receipt), finishReason = "STOP") {
  return Response.json({ candidates: [{ finishReason, content: { parts: [{ text }] } }] });
}

test("영수증 요청: 이미지와 JSON 스키마를 전송하고 품목·합계를 반환한다", async () => {
  let calls = 0;
  let body;
  const client = makeClient(async (url, options) => {
    calls += 1;
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent");
    assert.equal(options.headers["x-goog-api-key"], "test-key");
    body = JSON.parse(options.body);
    return reply();
  });
  const result = await client.extractReceipt(image);
  assert.equal(calls, 1);
  assert.deepEqual(body.contents[0].parts[0].inlineData, {
    mimeType: "image/jpeg", data: image.data.toString("base64"),
  });
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(body.generationConfig.responseJsonSchema.required, ["items", "adjustments", "totalAmount"]);
  assert.equal(result.items[0].name, "우유  1L");
  assert.equal(result.validation.totalsMatch, true);
});

test("영수증 요청: 비활성화 또는 잘못된 이미지일 때 호출하지 않는다", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return reply(); };
  assert.equal(await makeClient(fetchImpl, { apiKey: "" }).extractReceipt(image), null);
  const client = makeClient(fetchImpl);
  for (const input of [undefined, {}, { data: Buffer.from("bad"), mimeType: "image/jpeg" }]) {
    assert.equal(await client.extractReceipt(input), null);
  }
  assert.equal(calls, 0);
});

test("영수증 요청: WebP와 HEIC·HEIF를 변환 없이 해당 MIME으로 전달한다", async () => {
  const images = [
    { mimeType: "image/webp", data: Buffer.from("524946460c000000574542505650382000000000", "hex") },
    { mimeType: "image/heic", data: Buffer.from("000000186674797068656963000000006d69663168656963", "hex") },
    { mimeType: "image/heif", data: Buffer.from("00000018667479706d696631000000006d69663168656963", "hex") },
  ];
  for (const input of images) {
    let sent;
    const client = makeClient(async (url, options) => {
      sent = JSON.parse(options.body).contents[0].parts[0].inlineData;
      return reply();
    });
    assert.notEqual(await client.extractReceipt(input), null);
    assert.deepEqual(sent, { mimeType: input.mimeType, data: input.data.toString("base64") });
  }
});

test("영수증 요청: 429와 서버 오류에 재시도하지 않고 null을 반환한다", async () => {
  for (const status of [429, 500, 503]) {
    let calls = 0;
    const client = makeClient(async () => { calls += 1; return new Response("error", { status }); });
    assert.equal(await client.extractReceipt(image), null);
    assert.equal(calls, 1);
  }
});

test("영수증 요청: 잘린 응답, 잘못된 JSON과 스키마를 거부한다", async () => {
  const responses = [
    () => reply("{}", "MAX_TOKENS"),
    () => reply("not json"),
    () => reply("{}"),
    () => Response.json({ promptFeedback: { blockReason: "SAFETY" } }),
    () => new Response("not json"),
  ];
  for (const response of responses) {
    assert.equal(await makeClient(async () => response()).extractReceipt(image), null);
  }
});

test("영수증 요청: 금액이 달라도 수정할 수 있도록 결과와 차이를 반환한다", async () => {
  const client = makeClient(async () => reply(JSON.stringify({ ...receipt, totalAmount: 3000 })));
  const result = await client.extractReceipt(image);
  assert.equal(result.validation.totalsMatch, false);
  assert.equal(result.validation.difference, 300);
});

test("영수증 요청: 네트워크 오류와 시간 초과를 처리한다", async () => {
  assert.equal(await makeClient(async () => { throw new Error("network"); }).extractReceipt(image), null);
  let signal;
  const client = makeClient(async (url, options) => {
    signal = options.signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }, { receiptTimeoutMs: 20 });
  assert.equal(await client.extractReceipt(image), null);
  assert.equal(signal.aborted, true);
});

test("영수증 요청: 한 번의 실패 뒤 메뉴 추천도 계속 사용할 수 있다", async () => {
  let calls = 0;
  const client = makeClient(async () => {
    calls += 1;
    return calls === 1 ? new Response("limit", { status: 429 }) : reply("우유로 수프를 만드세요.");
  });
  assert.equal(await client.extractReceipt(image), null);
  assert.equal(await client.suggestMenu(["우유"]), "우유로 수프를 만드세요.");
});
