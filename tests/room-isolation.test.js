import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import { createFirebaseRoomStore } from "../server/firebase-room-store.js";

const rows = new Map();
let transactionQueue = Promise.resolve();
const db = {
  collection(name) {
    assert.equal(name, "rooms");
    return {
      doc(id) {
        return {
          id,
          async get() {
            const row = rows.get(id);
            return {
              exists: Boolean(row),
              data: () => structuredClone(row),
              get: (field) => structuredClone(row?.[field]),
            };
          },
        };
      },
    };
  },
  runTransaction(work) {
    const run = transactionQueue.then(() => work({
      get: (reference) => reference.get(),
      create(reference, data) {
        if (rows.has(reference.id)) throw new Error("Document already exists");
        rows.set(reference.id, structuredClone(data));
      },
      update(reference, data) {
        rows.set(reference.id, { ...rows.get(reference.id), ...structuredClone(data) });
      },
    }));
    transactionQueue = run.catch(() => {});
    return run;
  },
};
const rooms = createFirebaseRoomStore({ db });

let server;
let base;

before(() => {
  server = createApp({
    rooms,
    llm: { enabled: true, suggestMenu: async (items) => items.join(", ") },
    now: () => new Date("2026-12-15T03:00:00Z"),
  }).listen(0);
  base = `http://localhost:${server.address().port}/api`;
});

after(() => server.close());

async function call(method, path, { code, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(code ? { "X-Room-Code": code } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}

test("방마다 데이터가 분리되고 동시 변경도 모두 저장된다", async () => {
  const firstRoom = await call("POST", "/rooms");
  const secondRoom = await call("POST", "/rooms");
  assert.equal(firstRoom.status, 201);
  assert.equal(secondRoom.status, 201);
  assert.notEqual(firstRoom.body.code, secondRoom.body.code);

  const createExpense = (title) => call("POST", "/expenses", {
    code: firstRoom.body.code,
    body: { title, amount: 100, payer: "나", participants: ["나"] },
  });
  const responses = await Promise.all([createExpense("첫 번째"), createExpense("두 번째")]);
  assert.deepEqual(responses.map((response) => response.status), [201, 201]);

  const firstState = await call("GET", "/state", { code: firstRoom.body.code });
  const secondState = await call("GET", "/state", { code: secondRoom.body.code });
  assert.deepEqual(firstState.body.expenses.map((expense) => expense.title), ["첫 번째", "두 번째"]);
  assert.deepEqual(secondState.body.expenses, []);
  assert.deepEqual(secondState.body.fridgeItems, []);
});

test("데모 방은 상호평가용 데이터를 따로 저장하고 두 임박 식품을 추천에 사용한다", async () => {
  const firstRoom = await call("POST", "/rooms/demo");
  const secondRoom = await call("POST", "/rooms/demo");
  assert.equal(firstRoom.status, 201);
  assert.equal(secondRoom.status, 201);
  const firstCode = firstRoom.body.code;
  const secondCode = secondRoom.body.code;
  assert.notEqual(firstCode, secondCode);
  assert.equal((await call("GET", `/rooms/${firstCode}`)).status, 200);

  const { body: firstState } = await call("GET", "/state", { code: firstCode });
  assert.deepEqual(firstState.members, ["도윤", "준석", "지훈"]);
  assert.deepEqual(
    firstState.expenses.map(({ category, amount, payer }) => [category, amount, payer]),
    [["공과금", 39000, "도윤"], ["장보기", 51000, "준석"], ["월세", 420000, "지훈"]],
  );
  assert.deepEqual(
    firstState.fridgeItems.map(({ name, expirationDate, expiry, owner, storageType }) =>
      [name, expirationDate, expiry.status, expiry.daysLeft, owner, storageType]),
    [
      ["토마토", "2026-12-16", "soon", 1, "", "refrigerated"],
      ["달걀", "2026-12-17", "soon", 2, "", "refrigerated"],
      ["플레인 요거트", "2026-12-22", "fresh", 7, "도윤", "refrigerated"],
      ["스파게티 면", "2027-01-14", "fresh", 30, "준석", "room-temperature"],
    ],
  );
  assert.equal((await call("DELETE", "/fridge/demo-tomato", { code: firstCode })).status, 204);
  assert.deepEqual((await call("POST", "/fridge/menu-suggestion", { code: firstCode })).body.items, ["달걀"]);
  assert.deepEqual((await call("GET", "/state", { code: secondCode })).body, firstState);
  assert.deepEqual((await call("POST", "/fridge/menu-suggestion", { code: secondCode })).body.items, ["토마토", "달걀"]);
});

test("Firebase 모드의 데이터 API는 유효한 방 코드를 요구한다", async () => {
  assert.equal((await call("GET", "/state")).status, 400);
  assert.equal((await call("GET", "/state", { code: "ABC123" })).status, 404);
});

test("방별 임박 기준은 냉장고 상태와 메뉴 추천에 같이 적용된다", async () => {
  const { body: { code } } = await call("POST", "/rooms");
  const { body: { code: otherCode } } = await call("POST", "/rooms");
  rows.get(code).state.expiryThresholdDays = 0;
  await call("POST", "/fridge", {
    code,
    body: { items: [
      { name: "토마토", expirationDate: "2026-12-18" },
      { name: "달걀", expirationDate: "2026-12-20" },
      { name: "지난 식품", expirationDate: "2026-12-14" },
      { name: "기한 없는 식품" },
    ] },
  });
  assert.equal((await call("GET", "/state", { code })).body.expiryThresholdDays, 2);
  assert.equal((await call("POST", "/fridge/menu-suggestion", { code })).body.reason, "no-items");
  assert.equal((await call("PATCH", "/fridge/settings", {
    code, body: { expiryThresholdDays: 3 },
  })).status, 200);
  const { body: state } = await call("GET", "/state", { code });
  assert.equal(state.expiryThresholdDays, 3);
  const { body: list } = await call("GET", "/fridge", { code });
  assert.deepEqual(list, state.fridgeItems);
  assert.deepEqual(list.map(({ expiry }) => expiry.status), ["expired", "soon", "fresh", "unknown"]);
  assert.deepEqual((await call("POST", "/fridge/menu-suggestion", { code })).body.items, ["토마토"]);
  assert.equal((await call("GET", "/state", { code: otherCode })).body.expiryThresholdDays, 2);
  assert.equal((await call("PATCH", "/fridge/settings", {
    code, body: { expiryThresholdDays: -1 },
  })).status, 400);
  assert.equal((await call("PATCH", "/fridge/settings", {
    code, body: { expiryThresholdDays: 0 },
  })).status, 400);
  assert.equal((await call("PATCH", "/fridge/settings", {
    code, body: { expiryThresholdDays: 5 },
  })).status, 200);
  assert.deepEqual((await call("POST", "/fridge/menu-suggestion", { code })).body.items, ["토마토", "달걀"]);
});

test("등록한 식품을 현재 방에서 부분 수정하거나 삭제할 수 있다", async () => {
  const { body: { code } } = await call("POST", "/rooms");
  const { body: { code: otherCode } } = await call("POST", "/rooms");
  const { body: item } = await call("POST", "/fridge", {
    code, body: { name: "토마토", expirationDate: "2026-12-16", owner: "나" },
  });
  const path = `/fridge/${item.id}`;
  assert.equal((await call("PATCH", path, { code: otherCode, body: { name: "방울토마토" } })).status, 404);
  const edited = await call("PATCH", path, {
    code, body: { name: "방울토마토", expirationDate: "", storageType: "room-temperature", owner: "" },
  });
  assert.equal(edited.status, 200);
  assert.deepEqual(edited.body, {
    ...item, name: "방울토마토", expirationDate: "", storageType: "room-temperature", owner: "",
  });
  assert.equal((await call("PATCH", path, { code, body: { name: "새 이름" } })).body.storageType, "room-temperature");
  assert.equal((await call("PATCH", path, { code, body: { expirationDate: "2026-02-30" } })).status, 400);
  assert.equal((await call("DELETE", path, { code: otherCode })).status, 404);
  assert.equal((await call("DELETE", path, { code })).status, 204);
  assert.deepEqual((await call("GET", "/fridge", { code })).body, []);
});

test("장보기 구매 상태는 같은 방에서 재입장 후에도 공유되고 다른 방에는 반영되지 않는다", async () => {
  const code = (await call("POST", "/rooms")).body.code;
  const other = (await call("POST", "/rooms")).body.code;
  const body = { name: "오이" };
  const item = (await call("POST", "/shopping-list", { code, body })).body;
  const second = (await call("POST", "/shopping-list", { code: other, body })).body;
  const path = `/shopping-list/${item.id}`;
  assert.equal((await call("PATCH", path, { code, body: { completed: true } })).status, 200);
  const joined = (await call("GET", `/rooms/${code}`)).body.code;
  assert.equal(joined, code);
  assert.deepEqual((await call("GET", "/state", { code: joined })).body.shoppingList, [{ ...item, completed: true }]);
  assert.equal((await call("PATCH", path, { code: other, body: { completed: false } })).status, 404);
  assert.deepEqual((await call("GET", "/shopping-list", { code: other })).body, [{ ...second, completed: false }]);
  assert.equal((await call("GET", "/shopping-list", { code })).body[0].completed, true);
  assert.equal((await call("PATCH", path, { code: joined, body: { completed: false } })).status, 200);
  assert.deepEqual((await call("GET", "/shopping-list", { code })).body, [item]);
});

test("구매 상태가 없는 기존 품목은 조회만으로 저장 데이터를 바꾸지 않는다", async () => {
  const { code } = await rooms.createRoom();
  const item = { id: "legacy", name: "대파" };
  const store = await rooms.loadStore(code);
  await store.update((s) => ({ ...s, shoppingList: [item] }));
  const expected = [{ ...item, completed: false }];
  assert.deepEqual((await call("GET", "/shopping-list", { code })).body, expected);
  assert.deepEqual((await call("GET", "/state", { code })).body.shoppingList, expected);
  assert.deepEqual((await rooms.loadStore(code)).get().shoppingList, [item]);
  assert.equal((await call("PATCH", "/shopping-list/legacy", { code, body: { completed: true } })).status, 200);
  assert.deepEqual((await rooms.loadStore(code)).get().shoppingList, [{ ...item, completed: true }]);
});
