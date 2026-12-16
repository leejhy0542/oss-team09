// 프론트에서 서버 API를 부르는 함수 모음. script.js에서 import해서 localStorage 대신 쓴다.
let activeRoomCode = "";

async function request(method, path, body) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(activeRoomCode ? { "X-Room-Code": activeRoomCode } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error(data?.error ?? `요청 실패 (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  setRoomCode: (code) => {
    activeRoomCode = code;
  },
  createRoom: () => request("POST", "/rooms"),
  createDemoRoom: () => request("POST", "/rooms/demo"),
  validateRoom: (code) => request("GET", `/rooms/${encodeURIComponent(code)}`),
  getState: () => request("GET", "/state"),
  extractReceipt: async (file) => {
    const response = await fetch("/api/receipts/extract", {
      method: "POST",
      headers: {
        "Content-Type": file.type,
        ...(activeRoomCode ? { "X-Room-Code": activeRoomCode } : {}),
      },
      body: file,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error ?? `요청 실패 (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  },
  setMembers: (members) => request("PUT", "/members", { members }),
  addExpenseCategory: (category) => request("POST", "/categories", { category }),
  deleteExpenseCategory: (category) =>
    request("DELETE", `/categories/${encodeURIComponent(category)}`),

  addExpense: (expense) => request("POST", "/expenses", expense),
  deleteExpense: (id) => request("DELETE", `/expenses/${encodeURIComponent(id)}`),
  clearExpenses: () => request("DELETE", "/expenses"),

  getSettlement: () => request("GET", "/settlement"),
  completeTransfer: (transfer) => request("POST", "/transfers", transfer),

  getFridge: () => request("GET", "/fridge"),
  addFridgeItem: (item) => request("POST", "/fridge", item),
  addFridgeItems: (items) => request("POST", "/fridge", { items }),
  setFridgeExpiryThreshold: (expiryThresholdDays) =>
    request("PATCH", "/fridge/settings", { expiryThresholdDays }),
  updateFridgeItem: (id, item) => request("PATCH", `/fridge/${encodeURIComponent(id)}`, item),
  deleteFridgeItem: (id) => request("DELETE", `/fridge/${encodeURIComponent(id)}`),
  setFridgeStatus: (id, status) => request("PATCH", `/fridge/${encodeURIComponent(id)}`, { status }),
  getFridgeStats: (period = "all") =>
    request("GET", `/fridge/stats?period=${encodeURIComponent(period)}`),
  getMenuSuggestion: () => request("POST", "/fridge/menu-suggestion"),

  getShoppingList: () => request("GET", "/shopping-list"),
  addShoppingItem: (name) => request("POST", "/shopping-list", { name }),
  setShoppingItemCompleted: (id, completed) =>
    request("PATCH", `/shopping-list/${encodeURIComponent(id)}`, { completed }),
  deleteShoppingItem: (id) => request("DELETE", `/shopping-list/${encodeURIComponent(id)}`),
};
