import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../server/app.js";
import { createStore } from "../server/store.js";

test("카테고리 삭제: 안 쓰인 것만 지우고 마지막 하나는 남긴다", async () => {
  const store = await createStore();
  await store.update((s) => ({
    ...s,
    members: ["민지", "서준"],
    categories: ["공과금", "식비", "기타"],
    expenses: [{
      id: "e1", title: "전기", amount: 1000, category: "공과금",
      payer: "민지", participants: ["민지", "서준"], createdAt: "2026-11-30T00:00:00Z",
    }],
  }));
  const server = createApp({ store, llm: null }).listen(0);
  const base = `http://localhost:${server.address().port}/api/categories/`;
  const del = async (name) => {
    const res = await fetch(base + encodeURIComponent(name), { method: "DELETE" });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.deepEqual(await del("식비"), { status: 200, body: ["공과금", "기타"] });
    assert.equal((await del("공과금")).status, 409); // 지출에 쓰인 카테고리는 못 지움
    assert.equal((await del("없는카테고리")).status, 404);
    assert.deepEqual((await del("기타")).body, ["공과금"]); // 기본 카테고리도 지울 수 있음

    // 지출이 없어도 마지막 하나는 남긴다
    await store.update((s) => ({ ...s, expenses: [] }));
    const last = await del("공과금");
    assert.equal(last.status, 409);
    assert.match(last.body.error, /하나 이상/);
  } finally {
    server.close();
  }
});
