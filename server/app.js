// Express 앱. store와 llm을 밖에서 넣어 주므로 테스트에서 가짜로 바꿔 끼울 수 있다.
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import { calculateMinimumTransfers } from "../Calcul.js";
import { createDemoState } from "./demo-seed.js";
import { selectExpiringIngredients } from "./llm/menu-rules.js";
import {
  MAX_RECEIPT_BYTES,
  RECEIPT_FORMAT_MESSAGE,
  RECEIPT_IMAGE_TYPES,
  validateReceiptImage,
} from "./llm/receipt-rules.js";
import { calculateFridgeStats } from "./fridge-stats.js";
import {
  DEFAULT_EXPIRY_THRESHOLD_DAYS,
  EXPIRY_THRESHOLD_OPTIONS,
  calculateBalances,
  getExpiryStatus,
  getMembersInRecords,
  isFridgeItemVisible,
  normalizeName,
  todayInSeoul,
} from "./rules.js";
import {
  HttpError,
  validateExpense,
  validateExpenseCategory,
  validateGroceryItem,
  validateOwner,
  validateMembers,
  validateQuantity,
  validateTransfer,
} from "./validate.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// 화면 파일만 공개한다. 저장소 전체를 static으로 열면 data/나 .env가 노출된다.
const PUBLIC_FILES = [
  "index.html",
  "style.css",
  "script.js",
  "Calcul.js",
  "api.js",
  "menu-suggestion.js",
];
const DEMO_RECEIPT_FILE = "demo-receipt.jpeg";
const FRIDGE_STATUSES = ["available", "consumed", "discarded"];
const EXPIRY_ORDER = { expired: 0, soon: 1, fresh: 2, unknown: 3 };

function getSettlement(state) {
  const balances = calculateBalances(state);
  return {
    balances,
    transfers: calculateMinimumTransfers(balances),
    completedTransfers: state.completedTransfers,
  };
}

function getRoomExpiryThreshold({ expiryThresholdDays }) {
  return EXPIRY_THRESHOLD_OPTIONS.includes(expiryThresholdDays)
    ? expiryThresholdDays
    : DEFAULT_EXPIRY_THRESHOLD_DAYS;
}

function withExpiry(items, now, thresholdDays) {
  const today = todayInSeoul(now);
  return (
    items
      .filter((item) => isFridgeItemVisible(item, now))
      // 수량이 생기기 전에 등록한 식품은 1개로 본다
      .map((item) => ({
        ...item,
        quantity: item.quantity ?? 1,
        expiry: getExpiryStatus(item.expirationDate, today, thresholdDays),
      }))
      .sort((a, b) => {
        if (a.status !== b.status)
          return a.status === "available"
            ? -1
            : b.status === "available"
              ? 1
              : 0;
        return (
          EXPIRY_ORDER[a.expiry.status] - EXPIRY_ORDER[b.expiry.status] ||
          a.expirationDate.localeCompare(b.expirationDate)
        );
      })
  );
}

export function createApp({ store, rooms, llm, now = () => new Date() }) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  for (const file of PUBLIC_FILES) {
    app.get(`/${file}`, (req, res) => res.sendFile(file, { root: ROOT }));
  }
  app.get(`/${DEMO_RECEIPT_FILE}`, (req, res) => {
    res.download(
      fileURLToPath(new URL(`../${DEMO_RECEIPT_FILE}`, import.meta.url)),
    );
  });
  app.get("/", (req, res) => res.sendFile("index.html", { root: ROOT }));

  const api = express.Router();

  api.post("/rooms", async (req, res) => {
    if (!rooms)
      throw new HttpError(
        503,
        "방 공유를 사용하려면 서버에 Firebase를 설정해 주세요.",
      );
    res.status(201).json(await rooms.createRoom());
  });

  api.post("/rooms/demo", async (req, res) => {
    if (!rooms)
      throw new HttpError(
        503,
        "데모 방을 사용하려면 서버에 Firebase를 설정해 주세요.",
      );
    res.status(201).json(await rooms.createRoom(createDemoState()));
  });

  api.get("/rooms/:code", async (req, res) => {
    if (!rooms)
      throw new HttpError(
        503,
        "방 공유를 사용하려면 서버에 Firebase를 설정해 주세요.",
      );
    const code = req.params.code.toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code) || !(await rooms.hasRoom(code))) {
      throw new HttpError(404, "방 코드를 찾을 수 없습니다.");
    }
    res.json({ code });
  });

  api.use(async (req, res, next) => {
    if (!rooms) {
      req.roomStore = store;
      return next();
    }
    const code = req.get("X-Room-Code")?.toUpperCase();
    if (!code || !/^[A-Z0-9]{6}$/.test(code)) {
      throw new HttpError(
        400,
        "방 코드가 필요합니다. 방에 다시 입장해 주세요.",
      );
    }
    req.roomStore = await rooms.loadStore(code);
    if (!req.roomStore) throw new HttpError(404, "방 코드를 찾을 수 없습니다.");
    next();
  });

  const getStore = (req) => req.roomStore;

  // 지원 이미지 파일 자체를 본문으로 받아 추출 결과를 사용자 확인용으로 반환
  api.post(
    "/receipts/extract",
    express.raw({
      type: RECEIPT_IMAGE_TYPES,
      limit: MAX_RECEIPT_BYTES,
      inflate: false,
    }),
    async (req, res) => {
      const mimeType = req.is(RECEIPT_IMAGE_TYPES);
      if (!mimeType) {
        throw new HttpError(415, RECEIPT_FORMAT_MESSAGE);
      }
      validateReceiptImage(req.body, mimeType);
      if (!llm?.enabled || typeof llm.extractReceipt !== "function") {
        throw new HttpError(
          503,
          "영수증 인식 서비스를 현재 이용할 수 없습니다.",
        );
      }
      let receipt;
      try {
        receipt = await llm.extractReceipt({ data: req.body, mimeType });
      } catch {
        throw new HttpError(
          502,
          "영수증을 인식하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
      }
      if (!receipt) {
        throw new HttpError(
          502,
          "영수증을 인식하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
      }
      res.json(receipt);
    },
  );

  // 첫 화면을 그릴 때 한 번에 받는 전체 상태
  api.get("/state", (req, res) => {
    const state = getStore(req).get();
    const expiryThresholdDays = getRoomExpiryThreshold(state);
    res.json({
      ...state,
      expiryThresholdDays,
      fridgeItems: withExpiry(state.fridgeItems, now(), expiryThresholdDays),
      settlement: getSettlement(state),
    });
  });

  // 멤버
  api.get("/members", (req, res) => res.json(getStore(req).get().members));
  api.put("/members", async (req, res) => {
    const members = validateMembers(req.body?.members);
    const state = await getStore(req).update((s) => {
      // 기록에 있는 사람은 그대로 두고, 새 사람 추가나 기록에 없는 사람 수정은 허용한다
      const missing = [...getMembersInRecords(s)].filter(
        (name) => !members.includes(name),
      );
      if (missing.length > 0) {
        throw new HttpError(
          409,
          `${missing.join(", ")}님은 지출이나 송금 기록이 있어서 빼거나 이름을 바꿀 수 없습니다.`,
        );
      }
      return { ...s, members };
    });
    res.json(state.members);
  });

  // 사용자 카테고리
  api.post("/categories", async (req, res) => {
    const category = validateExpenseCategory(req.body?.category);
    const state = await getStore(req).update((s) => {
      if (s.categories.includes(category)) {
        throw new HttpError(409, "이미 등록된 카테고리입니다.");
      }
      return { ...s, categories: [...s.categories, category] };
    });
    res.status(201).json(state.categories);
  });

  // 카테고리 삭제. 지출에 쓰인 카테고리와 마지막 하나 남은 카테고리는 지울 수 없다.
  api.delete("/categories/:category", async (req, res) => {
    const category = req.params.category;
    const state = await getStore(req).update((s) => {
      if (!s.categories.includes(category)) {
        throw new HttpError(404, "카테고리를 찾을 수 없습니다.");
      }
      if (
        s.expenses.some((expense) => (expense.category ?? "기타") === category)
      ) {
        throw new HttpError(
          409,
          "이 카테고리로 기록된 지출이 있어서 지울 수 없습니다.",
        );
      }
      if (s.categories.length === 1) {
        throw new HttpError(409, "카테고리는 하나 이상 남아 있어야 합니다.");
      }
      return { ...s, categories: s.categories.filter((c) => c !== category) };
    });
    res.json(state.categories);
  });

  // 정산 지출
  api.get("/expenses", (req, res) => res.json(getStore(req).get().expenses));

  api.post("/expenses", async (req, res) => {
    let created;
    await getStore(req).update((s) => {
      const input = validateExpense(req.body, s.members, s.categories);
      const createdAt = now().toISOString();
      created = {
        id: randomUUID(),
        title: input.title,
        amount: input.amount,
        category: input.category,
        payer: input.payer,
        participants: input.participants,
        ...(input.splitPercentages === undefined
          ? {}
          : { splitPercentages: input.splitPercentages }),
        groceryItems: [],
        createdAt,
      };
      return {
        ...s,
        expenses: [...s.expenses, created],
      };
    });
    res.status(201).json(created);
  });

  api.delete("/expenses/:id", async (req, res) => {
    await getStore(req).update((s) => {
      if (!s.expenses.some((e) => e.id === req.params.id))
        throw new HttpError(404, "지출을 찾을 수 없습니다.");
      return {
        ...s,
        expenses: s.expenses.filter((e) => e.id !== req.params.id),
        settledExpenseIds: s.settledExpenseIds.filter(
          (id) => id !== req.params.id,
        ),
      };
    });
    res.status(204).end();
  });

  // 지출 전체 삭제. 냉장고 재고는 그대로 둔다.
  api.delete("/expenses", async (req, res) => {
    await getStore(req).update((s) => ({
      ...s,
      expenses: [],
      settledExpenseIds: [],
      completedTransfers: [],
    }));
    res.status(204).end();
  });

  // 정산
  api.get("/settlement", (req, res) =>
    res.json(getSettlement(getStore(req).get())),
  );

  // 송금 완료. 현재 정산 결과에 있는 송금과 정확히 일치해야 한다.
  api.post("/transfers", async (req, res) => {
    const transfer = validateTransfer(req.body);
    let completed;
    const state = await getStore(req).update((s) => {
      const pending = calculateMinimumTransfers(calculateBalances(s));
      const match = pending.some(
        (t) =>
          t.from === transfer.from &&
          t.to === transfer.to &&
          t.amount === transfer.amount,
      );
      if (!match)
        throw new HttpError(
          409,
          "현재 정산 결과에 없는 송금입니다. 화면을 새로고침해 주세요.",
        );
      completed = {
        id: randomUUID(),
        ...transfer,
        completedAt: now().toISOString(),
      };
      return { ...s, completedTransfers: [...s.completedTransfers, completed] };
    });
    res.status(201).json({ completed, settlement: getSettlement(state) });
  });

  // 냉장고
  api.get("/fridge", (req, res) => {
    const state = getStore(req).get();
    res.json(
      withExpiry(state.fridgeItems, now(), getRoomExpiryThreshold(state)),
    );
  });

  api.patch("/fridge/settings", async (req, res) => {
    const { expiryThresholdDays } = req.body ?? {};
    if (!EXPIRY_THRESHOLD_OPTIONS.includes(expiryThresholdDays)) {
      throw new HttpError(
        400,
        "임박 기준은 1일, 2일, 3일, 5일 또는 7일 이내 중에서 선택해 주세요.",
      );
    }
    await getStore(req).update((state) => ({ ...state, expiryThresholdDays }));
    res.json({ expiryThresholdDays });
  });

  // 장보기 없이 식품만 직접 등록. 하나({ name, ... })나 여러 개({ items: [...] }) 모두 받는다.
  api.post("/fridge", async (req, res) => {
    const inputs = Array.isArray(req.body?.items) ? req.body.items : [req.body];
    if (inputs.length === 0)
      throw new HttpError(400, "등록할 식품을 한 개 이상 입력해 주세요.");
    const purchasedAt = now().toISOString();
    const created = inputs.map((input) => ({
      id: randomUUID(),
      owner: "",
      ...validateGroceryItem(input, getStore(req).get().members),
      purchasedAt,
      expenseId: "",
      status: "available",
    }));
    // 산 식품과 같은 이름은 다음 장보기 목록에서 지운다 (장보기 기록과 같은 규칙)
    const bought = new Set(created.map((item) => normalizeName(item.name)));
    await getStore(req).update((s) => ({
      ...s,
      fridgeItems: [...s.fridgeItems, ...created],
      shoppingList: s.shoppingList.filter(
        (item) => !bought.has(normalizeName(item.name)),
      ),
    }));
    res.status(201).json(Array.isArray(req.body?.items) ? created : created[0]);
  });

  // 변경할 식품 정보만 보내면 된다.
  api.patch("/fridge/:id", async (req, res) => {
    const { status, owner, name, quantity, expirationDate, storageType } =
      req.body ?? {};
    const changesDetails =
      name !== undefined ||
      quantity !== undefined ||
      expirationDate !== undefined ||
      storageType !== undefined;
    if (status === undefined && owner === undefined && !changesDetails) {
      throw new HttpError(400, "바꿀 식품 정보를 보내 주세요.");
    }
    if (status !== undefined && !FRIDGE_STATUSES.includes(status)) {
      throw new HttpError(
        400,
        "상태는 available, consumed, discarded 중 하나여야 합니다.",
      );
    }
    let updated;
    await getStore(req).update((s) => {
      const item = s.fridgeItems.find((i) => i.id === req.params.id);
      if (!item) throw new HttpError(404, "식품을 찾을 수 없습니다.");
      updated = { ...item };
      if (quantity !== undefined && (status ?? item.status) !== "available") {
        throw new HttpError(
          409,
          "보관 중인 식품만 수량을 바꿀 수 있습니다. 먼저 취소해 주세요.",
        );
      }
      if (changesDetails) {
        Object.assign(
          updated,
          validateGroceryItem({
            name: name === undefined ? item.name : name,
            quantity: quantity === undefined ? (item.quantity ?? 1) : quantity,
            expirationDate:
              expirationDate === undefined
                ? item.expirationDate
                : expirationDate,
            storageType:
              storageType === undefined ? item.storageType : storageType,
          }),
        );
      }
      if (owner !== undefined) updated.owner = validateOwner(owner, s.members);
      if (status !== undefined) {
        // 다 먹음·폐기로 바꾸면 바꾼 시각을 남기고, 보관 중으로 되돌리면(취소) 지운다
        delete updated.statusChangedAt;
        updated.status = status;
        if (status !== "available")
          updated.statusChangedAt = now().toISOString();
      }
      return {
        ...s,
        fridgeItems: s.fridgeItems.map((i) => (i.id === item.id ? updated : i)),
      };
    });
    res.json(updated);
  });

  // 보관 중인 식품을 count개(기본 1개) 먹음. 남은 수량이 0이 되면 다 먹음으로 바꾼다.
  // 여러 사람이 동시에 눌러도 저장소 update 안에서 현재 수량을 기준으로 줄인다.
  api.post("/fridge/:id/consume", async (req, res) => {
    const count = validateQuantity(
      req.body?.count,
      "먹은 수량은 1 이상의 정수로 입력해 주세요.",
    );
    let updated;
    await getStore(req).update((s) => {
      const item = s.fridgeItems.find((i) => i.id === req.params.id);
      if (!item) throw new HttpError(404, "식품을 찾을 수 없습니다.");
      if (item.status !== "available") {
        throw new HttpError(
          409,
          "보관 중인 식품만 먹음으로 표시할 수 있습니다.",
        );
      }
      const quantity = item.quantity ?? 1;
      if (count > quantity) {
        throw new HttpError(
          409,
          `남은 수량(${quantity}개)보다 많이 먹을 수 없습니다.`,
        );
      }
      updated = { ...item, quantity: quantity - count };
      if (updated.quantity === 0) {
        // 다 먹음 기록에는 마지막 수량을 남겨 두고, 취소하면 그만큼 다시 보관 중이 된다
        updated.quantity = count;
        updated.status = "consumed";
        updated.statusChangedAt = now().toISOString();
      }
      return {
        ...s,
        fridgeItems: s.fridgeItems.map((i) => (i.id === item.id ? updated : i)),
      };
    });
    res.json(updated);
  });

  api.delete("/fridge/:id", async (req, res) => {
    await getStore(req).update((state) => {
      const fridgeItems = state.fridgeItems.filter(
        (item) => item.id !== req.params.id,
      );
      if (fridgeItems.length === state.fridgeItems.length) {
        throw new HttpError(404, "식품을 찾을 수 없습니다.");
      }
      return { ...state, fridgeItems };
    });
    res.status(204).end();
  });

  // 계산 규칙 5번: 사람별 냉장고 점유. 7일 지나 목록에서 숨긴 식품도 기록으로 함께 센다.
  // ?period=all(기본) | 1m(최근 30일) | 3m(최근 90일)
  api.get("/fridge/stats", (req, res) => {
    const { members, fridgeItems } = getStore(req).get();
    const period =
      typeof req.query.period === "string" ? req.query.period : "all";
    res.json(
      calculateFridgeStats(members, fridgeItems, { period, now: now() }),
    );
  });

  // 임박 식품으로 한 줄 메뉴 제안 (LLM 자리).
  // LLM 담당이 만들 객체 모양: { enabled: true, suggestMenu: async (식품이름배열) => "한 줄 메뉴" 또는 null }
  // llm이 없거나 실패하면 200으로 suggestion: null을 줘서 나머지 기능은 그대로 동작한다.
  api.post("/fridge/menu-suggestion", async (req, res) => {
    const today = todayInSeoul(now());
    const state = getStore(req).get();
    const expiryThresholdDays = getRoomExpiryThreshold(state);
    const soonItems = selectExpiringIngredients(
      state.fridgeItems,
      today,
      expiryThresholdDays,
    ).map((item) => item.name);
    if (soonItems.length === 0) {
      return res.json({
        items: [],
        suggestion: null,
        reason: "no-items",
        expiryThresholdDays,
      });
    }
    if (!llm?.enabled)
      return res.json({
        items: soonItems,
        suggestion: null,
        reason: "llm-disabled",
      });
    const suggestion = await llm.suggestMenu(soonItems);
    res.json({
      items: soonItems,
      suggestion,
      reason: suggestion ? "ok" : "llm-failed",
    });
  });

  // 다음 장보기 목록
  api.get("/shopping-list", (req, res) =>
    res.json(getStore(req).get().shoppingList),
  );

  api.post("/shopping-list", async (req, res) => {
    const name = req.body?.name;
    if (
      typeof name !== "string" ||
      name.trim() === "" ||
      name.trim().length > 50
    ) {
      throw new HttpError(400, "품목 이름은 1~50자로 입력해 주세요.");
    }
    const created = { id: randomUUID(), name: name.trim() };
    await getStore(req).update((s) => {
      if (
        s.shoppingList.some(
          (i) => normalizeName(i.name) === normalizeName(name),
        )
      ) {
        throw new HttpError(409, "이미 장보기 목록에 있는 품목입니다.");
      }
      return { ...s, shoppingList: [...s.shoppingList, created] };
    });
    res.status(201).json(created);
  });

  api.delete("/shopping-list/:id", async (req, res) => {
    await getStore(req).update((s) => {
      if (!s.shoppingList.some((i) => i.id === req.params.id))
        throw new HttpError(404, "품목을 찾을 수 없습니다.");
      return {
        ...s,
        shoppingList: s.shoppingList.filter((i) => i.id !== req.params.id),
      };
    });
    res.status(204).end();
  });

  app.use("/api", api);
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "없는 API입니다." }),
  );

  // 에러는 모두 { error: 메시지 } 형태로 돌려준다
  app.use((error, req, res, next) => {
    if (error instanceof HttpError)
      return res.status(error.status).json({ error: error.message });
    if (error.status === 502) {
      return res
        .status(502)
        .json({
          error:
            "데이터베이스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.",
        });
    }
    if (error.type === "entity.too.large") {
      const message =
        req.path === "/api/receipts/extract"
          ? "영수증 이미지는 5MB 이하여야 합니다."
          : "요청 데이터가 너무 큽니다.";
      return res.status(413).json({ error: message });
    }
    if (error.type === "encoding.unsupported") {
      return res
        .status(415)
        .json({ error: "압축하지 않은 이미지 파일을 보내 주세요." });
    }
    if (error.type === "entity.parse.failed")
      return res.status(400).json({ error: "JSON 형식이 올바르지 않습니다." });
    if (error instanceof RangeError || error instanceof TypeError) {
      return res.status(400).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: "서버 오류가 발생했습니다." });
  });

  return app;
}
