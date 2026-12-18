import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import { createStore } from "../server/store.js";
import { validateGroceryItem, validateQuantity } from "../server/validate.js";

let server;
let base;

before(async () => {
  const store = await createStore(); // 메모리 저장소
  const app = createApp({ store, now: () => new Date("2026-11-16T03:00:00Z") });
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

test("수량은 1~99 정수만 받고, 보내지 않으면 1개로 본다", () => {
  assert.equal(validateQuantity(undefined), 1);
  assert.equal(validateQuantity(3), 3);
  assert.equal(validateQuantity(99), 99);
  for (const value of [0, -1, 100, 1.5, "3", NaN]) {
    assert.throws(() => validateQuantity(value), /수량/);
  }
  assert.equal(validateGroceryItem({ name: "우유" }).quantity, 1);
  assert.equal(validateGroceryItem({ name: "계란", quantity: 10 }).quantity, 10);
  assert.throws(() => validateGroceryItem({ name: "계란", quantity: 0 }), /수량/);
});

test("식품을 수량과 함께 등록하고, 잘못된 수량은 400을 돌려준다", async () => {
  const created = await call("POST", "/fridge", {
    items: [{ name: "계란", quantity: 10 }, { name: "우유" }],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body[0].quantity, 10);
  assert.equal(created.body[1].quantity, 1);

  assert.equal((await call("POST", "/fridge", { name: "두부", quantity: 0 })).status, 400);
  assert.equal((await call("POST", "/fridge", { name: "두부", quantity: 2.5 })).status, 400);
  assert.equal((await call("POST", "/fridge", { name: "두부", quantity: "2" })).status, 400);
});

test("1개 먹음은 수량을 줄이고, 0이 되면 다 먹음으로 바뀐다", async () => {
  const [item] = (await call("POST", "/fridge", { items: [{ name: "요거트", quantity: 2 }] })).body;

  const first = await call("POST", `/fridge/${item.id}/consume`, { count: 1 });
  assert.equal(first.status, 200);
  assert.equal(first.body.quantity, 1);
  assert.equal(first.body.status, "available");

  const last = await call("POST", `/fridge/${item.id}/consume`, {});
  assert.equal(last.status, 200);
  assert.equal(last.body.status, "consumed");
  assert.equal(last.body.statusChangedAt, "2026-11-16T03:00:00.000Z");
  // 다 먹은 식품은 더 먹을 수 없다
  assert.equal((await call("POST", `/fridge/${item.id}/consume`, { count: 1 })).status, 409);

  // 취소하면 마지막 수량(1개)이 다시 보관 중이 된다
  const restored = (await call("PATCH", `/fridge/${item.id}`, { status: "available" })).body;
  assert.equal(restored.status, "available");
  assert.equal(restored.quantity, 1);
});

test("남은 수량보다 많이 먹거나 잘못된 수를 보내면 거부한다", async () => {
  const [item] = (await call("POST", "/fridge", { items: [{ name: "사과", quantity: 3 }] })).body;
  assert.equal((await call("POST", `/fridge/${item.id}/consume`, { count: 4 })).status, 409);
  assert.equal((await call("POST", `/fridge/${item.id}/consume`, { count: 0 })).status, 400);
  assert.equal((await call("POST", `/fridge/${item.id}/consume`, { count: "1" })).status, 400);
  assert.equal((await call("POST", "/fridge/없는식품/consume", { count: 1 })).status, 404);

  // 한 번에 여러 개를 먹을 수도 있다
  assert.equal((await call("POST", `/fridge/${item.id}/consume`, { count: 2 })).body.quantity, 1);
});

test("동시에 1개 먹음을 눌러도 수량이 정확히 줄어든다", async () => {
  const [item] = (await call("POST", "/fridge", { items: [{ name: "귤", quantity: 5 }] })).body;
  const results = await Promise.all(
    Array.from({ length: 3 }, () => call("POST", `/fridge/${item.id}/consume`, { count: 1 })),
  );
  assert.ok(results.every((r) => r.status === 200));
  const fridge = (await call("GET", "/fridge")).body;
  assert.equal(fridge.find((i) => i.id === item.id).quantity, 2);
});

test("수정 창에서 수량을 바꿀 수 있고, 다른 정보를 바꿔도 수량은 유지된다", async () => {
  const [item] = (await call("POST", "/fridge", { items: [{ name: "맥주", quantity: 6 }] })).body;
  assert.equal((await call("PATCH", `/fridge/${item.id}`, { quantity: 4 })).body.quantity, 4);
  const renamed = (await call("PATCH", `/fridge/${item.id}`, { name: "캔맥주" })).body;
  assert.equal(renamed.name, "캔맥주");
  assert.equal(renamed.quantity, 4);
  assert.equal((await call("PATCH", `/fridge/${item.id}`, { quantity: 0 })).status, 400);
});

test("수량이 없는 예전 식품은 1개로 보여 준다", async () => {
  const store = await createStore();
  await store.update((s) => ({
    ...s,
    fridgeItems: [{ id: "old", name: "김치", expirationDate: "", status: "available" }],
  }));
  const app = createApp({ store, now: () => new Date("2026-11-16T03:00:00Z") });
  const s = app.listen(0);
  const url = `http://localhost:${s.address().port}/api`;
  try {
    const fridge = await (await fetch(`${url}/fridge`)).json();
    assert.equal(fridge[0].quantity, 1);
    const res = await fetch(`${url}/fridge/old/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count: 1 }),
    });
    assert.equal((await res.json()).status, "consumed");
  } finally {
    s.close();
  }
});

  // 다 먹은 식품은 수량을 바꿀 수 없고, 이름 같은 다른 정보는 바꿀 수 있다
  await call("PATCH", `/fridge/${item.id}`, { status: "consumed" });
  assert.equal((await call("PATCH", `/fridge/${item.id}`, { quantity: 2 })).status, 409);
  assert.equal((await call("PATCH", `/fridge/${item.id}`, { name: "맥주" })).status, 200);