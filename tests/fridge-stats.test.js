import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateDiscardRate, calculateFridgeStats, isInStatsPeriod } from "../server/fridge-stats.js";

const item = (owner, status) => ({ owner, status });

test("사람별 냉장고 점유: 주인별로 등록 수와 상태별 수를 센다", () => {
  const stats = calculateFridgeStats(
    ["민지", "서준"],
    [
      item("민지", "available"),
      item("민지", "consumed"),
      item("민지", "discarded"),
      item("서준", "consumed"),
    ],
  );
  assert.deepEqual(stats, [
    { name: "민지", total: 3, available: 1, consumed: 1, discarded: 1, discardRate: 50 },
    { name: "서준", total: 1, available: 0, consumed: 1, discarded: 0, discardRate: 0 },
  ]);
});

test("사람별 냉장고 점유: 등록한 식품이 없는 멤버도 0으로 보여준다", () => {
  const stats = calculateFridgeStats(["민지", "서준"], [item("민지", "available")]);
  assert.deepEqual(stats[1], {
    name: "서준", total: 0, available: 0, consumed: 0, discarded: 0, discardRate: null,
  });
});

test("사람별 냉장고 점유: 주인이 없거나 멤버가 아니면 공용으로 모은다", () => {
  const stats = calculateFridgeStats(
    ["민지", "서준"],
    [item("", "discarded"), item(undefined, "available"), item("떠난사람", "consumed")],
  );
  const noOwner = stats.find((row) => row.name === "공용");
  assert.equal(stats.length, 3);
  assert.equal(noOwner.total, 3);
  assert.equal(noOwner.discardRate, 50);
});

test("폐기율: 보관 중은 빼고, 끝난 식품이 없으면 null", () => {
  assert.equal(calculateDiscardRate(0, 0), null);
  assert.equal(calculateDiscardRate(2, 1), 33.3);
  assert.equal(calculateDiscardRate(0, 4), 100);
});

test("사람별 냉장고 점유: 배열이 아니면 거부한다", () => {
  assert.throws(() => calculateFridgeStats(null, []), TypeError);
});

test("폐기율 기간: 최근 1개월, 3개월 안에 끝나거나 등록된 식품만 센다", () => {
  const now = new Date("2026-11-30T00:00:00Z");
  const items = [
    { owner: "민지", status: "discarded", purchasedAt: "2026-08-01T00:00:00Z", statusChangedAt: "2026-11-20T00:00:00Z" },
    { owner: "민지", status: "consumed", purchasedAt: "2026-09-01T00:00:00Z", statusChangedAt: "2026-09-15T00:00:00Z" },
    { owner: "민지", status: "available", purchasedAt: "2026-11-25T00:00:00Z" },
    { owner: "민지", status: "available", purchasedAt: "2026-05-01T00:00:00Z" },
  ];
  const row = (period) => calculateFridgeStats(["민지"], items, { period, now })[0];
  assert.deepEqual([row("all").total, row("1m").total, row("3m").total], [4, 2, 3]);
  assert.equal(row("1m").discardRate, 100); // 최근 1개월엔 폐기 1개만 끝남
  assert.equal(row("3m").discardRate, 50);
});

test("폐기율 기간: 날짜 없는 예전 기록은 기간을 고르면 빠지고, 없는 기간은 거부한다", () => {
  const now = new Date("2026-11-30T00:00:00Z");
  assert.equal(isInStatsPeriod({ status: "available" }, "all", now), true);
  assert.equal(isInStatsPeriod({ status: "available" }, "1m", now), false);
  assert.throws(() => isInStatsPeriod({}, "1y", now), RangeError);
});

test("폐기율 기간 API: period로 기간을 고르고 잘못된 값은 400", async () => {
  const { createApp } = await import("../server/app.js");
  const { createStore } = await import("../server/store.js");
  const store = await createStore();
  await store.update((s) => ({
    ...s,
    members: ["민지", "서준"],
    fridgeItems: [
      { id: "a", name: "우유", owner: "민지", status: "discarded", purchasedAt: "2026-11-01T00:00:00Z", statusChangedAt: "2026-11-20T00:00:00Z" },
      { id: "b", name: "계란", owner: "민지", status: "consumed", purchasedAt: "2026-06-01T00:00:00Z", statusChangedAt: "2026-06-10T00:00:00Z" },
    ],
  }));
  const server = createApp({ store, llm: null, now: () => new Date("2026-11-30T00:00:00Z") }).listen(0);
  const base = `http://localhost:${server.address().port}/api/fridge/stats`;
  try {
    const all = await (await fetch(base)).json();
    const recent = await (await fetch(`${base}?period=1m`)).json();
    assert.equal(all[0].discardRate, 50);
    assert.equal(recent[0].discardRate, 100);
    assert.equal((await fetch(`${base}?period=1y`)).status, 400);
  } finally {
    server.close();
  }
});
