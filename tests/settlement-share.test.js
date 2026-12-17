import test from "node:test";
import assert from "node:assert/strict";
import { bindSettlementCopy, formatSettlementText } from "../settlement-share.js";

// 2026-12-17 09:00 (한국 시간 18:00)
const NOW = new Date("2026-12-17T09:00:00Z");

// 버튼에서 쓰는 textContent와 클릭 이벤트만 가진 가짜 요소
class FakeButton extends EventTarget {
  textContent = "정산 내용 복사";
}

test("대기 중인 송금을 날짜 줄과 한 줄씩의 송금 안내로 만들기", () => {
  const text = formatSettlementText(
    [
      { from: "서준", to: "민지", amount: 3333 },
      { from: "하은", to: "민지", amount: 1234567 },
    ],
    NOW,
  );
  assert.equal(
    text,
    "[모아씀 정산] 12월 17일 기준\n· 서준 → 민지 3,333원\n· 하은 → 민지 1,234,567원",
  );
});

test("날짜는 한국 시간 기준으로 표시", () => {
  // UTC로는 12월 17일 15:30이지만 한국 시간은 12월 18일 00:30
  const text = formatSettlementText(
    [{ from: "서준", to: "민지", amount: 1000 }],
    new Date("2026-12-17T15:30:00Z"),
  );
  assert.match(text, /^\[모아씀 정산\] 12월 18일 기준\n/);
});

test("대기 중인 송금이 없거나 목록이 아니면 빈 문자열", () => {
  assert.equal(formatSettlementText([], NOW), "");
  assert.equal(formatSettlementText(undefined, NOW), "");
});

test("버튼을 누르면 정산 텍스트를 복사하고 잠시 뒤 버튼 이름을 되돌림", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const button = new FakeButton();
  const copied = [];
  const copy = bindSettlementCopy({
    button,
    getTransfers: () => [{ from: "서준", to: "민지", amount: 3333 }],
    writeText: async (text) => copied.push(text),
    now: () => NOW,
  });

  await copy();
  assert.deepEqual(copied, ["[모아씀 정산] 12월 17일 기준\n· 서준 → 민지 3,333원"]);
  assert.equal(button.textContent, "복사했어요");

  t.mock.timers.tick(2000);
  assert.equal(button.textContent, "정산 내용 복사");
});

test("클릭 이벤트로 복사 요청", async () => {
  const button = new FakeButton();
  let calls = 0;
  bindSettlementCopy({
    button,
    getTransfers: () => [{ from: "서준", to: "민지", amount: 3333 }],
    writeText: async () => { calls += 1; },
    now: () => NOW,
    resetDelay: 0,
  });
  button.dispatchEvent(new Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
});

test("대기 중인 송금이 없으면 클립보드를 건드리지 않음", async () => {
  const button = new FakeButton();
  let calls = 0;
  const copy = bindSettlementCopy({
    button,
    getTransfers: () => [],
    writeText: async () => { calls += 1; },
  });
  await copy();
  assert.equal(calls, 0);
  assert.equal(button.textContent, "정산 내용 복사");
});

test("클립보드를 쓸 수 없으면 실패 안내를 전달하고 버튼 이름은 유지", async () => {
  const button = new FakeButton();
  const errors = [];
  const copy = bindSettlementCopy({
    button,
    getTransfers: () => [{ from: "서준", to: "민지", amount: 3333 }],
    writeText: () => { throw new TypeError("clipboard unavailable"); },
    onError: (message) => errors.push(message),
    now: () => NOW,
  });
  await copy();
  assert.equal(errors.length, 1);
  assert.match(errors[0], /복사하지 못했어요/);
  assert.equal(button.textContent, "정산 내용 복사");
});

test("버튼이나 송금 목록 함수가 없으면 오류", () => {
  assert.throws(() => bindSettlementCopy({ getTransfers: () => [] }), TypeError);
  assert.throws(() => bindSettlementCopy({ button: new FakeButton() }), TypeError);
});
