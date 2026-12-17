import { DAY_MS, todayInSeoul } from "./rules.js";
import { createDefaultState } from "./store.js";

function expirationDateAfter(today, days) {
  const start = Date.parse(`${today}T00:00:00Z`);
  return new Date(start + days * DAY_MS).toISOString().slice(0, 10);
}

// 새 데모 방은 생성한 날을 기준으로 임박 식품을 체험할 수 있게 한다.
export function createDemoState(now = new Date()) {
  const state = createDefaultState();
  const members = ["도윤", "준석", "지훈"];
  const today = todayInSeoul(now);
  const timestamp = now.toISOString();
  const expenses = [
    { id: "demo-utilities", title: "전기, 수도 요금", amount: 39000, category: "공과금", payer: "도윤" },
    { id: "demo-groceries", title: "주말 마트 장보기", amount: 51000, category: "장보기", payer: "준석" },
    { id: "demo-rent", title: "월세", amount: 420000, category: "월세", payer: "지훈" },
  ].map((expense) => ({
    ...expense,
    participants: [...members],
    groceryItems: [],
    createdAt: timestamp,
  }));

  const fridgeItems = [
    { id: "demo-tomato", name: "토마토", owner: "", storageType: "refrigerated", days: 1 },
    { id: "demo-eggs", name: "달걀", owner: "", storageType: "refrigerated", days: 2 },
    { id: "demo-yogurt", name: "플레인 요거트", owner: "도윤", storageType: "refrigerated", days: 7 },
    { id: "demo-pasta", name: "스파게티 면", owner: "준석", storageType: "room-temperature", days: 30 },
  ].map(({ days, ...item }) => ({
    ...item,
    expirationDate: expirationDateAfter(today, days),
    purchasedAt: timestamp,
    expenseId: "",
    status: "available",
  }));

  return {
    ...state,
    members,
    categories: [...state.categories, "장보기"],
    expenses,
    fridgeItems,
  };
}
