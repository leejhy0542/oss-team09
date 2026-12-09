import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { calculateMinimumTransfers } from "../Calcul.js";
import { createDemoState } from "../server/demo-seed.js";
import { selectExpiringIngredients } from "../server/llm/menu-rules.js";
import { calculateBalances, todayInSeoul } from "../server/rules.js";
import { createStore } from "../server/store.js";
import { validateExpense, validateGroceryItem } from "../server/validate.js";

const now = new Date("2026-12-31T16:00:00Z");

test("데모 장부에 공과금, 장보기, 월세가 있고 구성원이 한 번씩 결제한다", () => {
  const state = createDemoState(now);
  assert.deepEqual(state.expenses.map((expense) => expense.category), ["공과금", "장보기", "월세"]);
  assert.deepEqual(state.expenses.map((expense) => expense.payer), state.members);
  for (const expense of state.expenses) {
    assert.doesNotThrow(() => validateExpense(expense, state.members, state.categories));
  }
  const transfers = calculateMinimumTransfers(calculateBalances(state));
  assert.deepEqual(transfers, [
    { from: "도윤", to: "지훈", amount: 131000 },
    { from: "준석", to: "지훈", amount: 119000 },
  ]);
});

test("한국 시간 기준으로 토마토와 달걀만 기한 임박 재료가 된다", () => {
  const state = createDemoState(now);
  for (const item of state.fridgeItems) {
    assert.doesNotThrow(() => validateGroceryItem(item, state.members));
  }
  const selected = selectExpiringIngredients(state.fridgeItems, todayInSeoul(now));
  assert.deepEqual(selected.map(({ name, expirationDate }) => [name, expirationDate]), [
    ["토마토", "2027-01-02"],
    ["달걀", "2027-01-03"],
  ]);
});

test("데모 저장 파일이 없을 때 예시 데이터를 사용하고 이후에는 저장한 기록을 읽는다", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "moasseum-demo-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "demo-state.json");
  const store = await createStore(file, { createInitialState: () => createDemoState(now) });
  assert.equal(store.get().expenses.length, 3);
  assert.equal(store.get().fridgeItems.length, 4);

  const savedState = await store.update((state) => ({ ...state, expenses: [] }));
  const restarted = await createStore(file, {
    createInitialState: () => assert.fail("저장한 기록이 있으면 데모를 다시 채우면 안 된다"),
  });
  assert.deepEqual(restarted.get(), savedState);
});

test("일반 저장소는 파일이 없으면 빈 장부와 냉장고로 시작한다", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "moasseum-normal-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = await createStore(join(dir, "state.json"));
  assert.deepEqual(store.get().expenses, []);
  assert.deepEqual(store.get().fridgeItems, []);
});
