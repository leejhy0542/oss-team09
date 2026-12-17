import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../server/app.js";
import { createDemoState } from "../server/demo-seed.js";
import { selectExpiringIngredients } from "../server/llm/menu-rules.js";
import { createStore } from "../server/store.js";

for (const [timestamp, today, dates] of [
  ["2026-12-18T03:00:00Z", "2026-12-18", ["2026-12-19", "2026-12-20", "2026-12-25", "2027-01-17"]],
  ["2026-12-31T14:59:59Z", "2026-12-31", ["2027-01-01", "2027-01-02", "2027-01-07", "2027-01-30"]],
  ["2026-12-31T15:00:00Z", "2027-01-01", ["2027-01-02", "2027-01-03", "2027-01-08", "2027-01-31"]],
  ["2028-02-28T03:00:00Z", "2028-02-28", ["2028-02-29", "2028-03-01", "2028-03-06", "2028-03-29"]],
  ["2027-02-28T03:00:00Z", "2027-02-28", ["2027-03-01", "2027-03-02", "2027-03-07", "2027-03-30"]],
]) {
  test(`데모 날짜: ${timestamp}에 생성해도 두 임박 식품을 추천한다`, () => {
    const now = new Date(timestamp);
    const state = createDemoState(now);
    assert.deepEqual(state.fridgeItems.map((item) => item.expirationDate), dates);
    assert.deepEqual(
      selectExpiringIngredients(state.fridgeItems, today).map((item) => item.name),
      ["토마토", "달걀"],
    );
    assert.ok(state.fridgeItems.every((item) => item.purchasedAt === now.toISOString()));
    assert.ok(state.expenses.every((expense) => expense.createdAt === now.toISOString()));
    assert.equal(now.toISOString(), new Date(timestamp).toISOString());
  });
}

test("데모 생성 API는 서버 시각을 사용하고 저장된 소비기한은 다음 날에도 유지한다", async () => {
  let currentTime = new Date("2026-12-31T15:00:00Z");
  const store = await createStore();
  const calls = [];
  const rooms = {
    async createRoom(state) {
      await store.update(() => state);
      return { code: "ABC123" };
    },
    async loadStore(code) {
      return code === "ABC123" ? store : null;
    },
  };
  const server = createApp({
    rooms,
    now: () => currentTime,
    llm: { enabled: true, suggestMenu: async (items) => {
      calls.push(items);
      return "토마토 달걀 볶음";
    } },
  }).listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const headers = { "X-Room-Code": "ABC123" };
  try {
    const created = await fetch(`${base}/rooms/demo`, { method: "POST" });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { code: "ABC123" });
    const stateResponse = await fetch(`${base}/state`, { headers });
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json();
    assert.deepEqual(state.fridgeItems.map((item) => item.expiry.daysLeft), [1, 2, 7, 30]);
    const suggestion = await fetch(`${base}/fridge/menu-suggestion`, { method: "POST", headers });
    assert.equal(suggestion.status, 200);
    assert.equal((await suggestion.json()).reason, "ok");
    assert.deepEqual(calls, [["토마토", "달걀"]]);

    currentTime = new Date("2027-01-04T03:00:00Z");
    const laterResponse = await fetch(`${base}/state`, { headers });
    assert.equal(laterResponse.status, 200);
    const later = await laterResponse.json();
    assert.deepEqual(
      later.fridgeItems.map((item) => item.expirationDate),
      state.fridgeItems.map((item) => item.expirationDate),
    );
    assert.equal(later.fridgeItems[0].expiry.status, "expired");
  } finally {
    server.close();
  }
});
