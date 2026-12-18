import {
  DEFAULT_EXPENSE_CATEGORIES,
  calculateMonthlySpendingSummary,
  calculateShares,
} from "./Calcul.js";
import { api } from "./api.js";
import { bindMenuSuggestion } from "./menu-suggestion.js";
const wonFormatter = new Intl.NumberFormat("ko-KR");

const elements = {
  stateNotice: document.querySelector("#state-notice"),
  form: document.querySelector("#expense-form"),
  groceryForm: document.querySelector("#grocery-form"),
  expenseName: document.querySelector("#expense-name"),
  expenseAmount: document.querySelector("#expense-amount"),
  amountQuickButtons: document.querySelector("#amount-quick-buttons"),
  expenseCategory: document.querySelector("#expense-category"),
  newExpenseCategory: document.querySelector("#new-expense-category"),
  addExpenseCategory: document.querySelector("#add-expense-category"),
  deleteExpenseCategory: document.querySelector("#delete-expense-category"),
  groceryName: document.querySelector("#grocery-name"),
  groceryExpiration: document.querySelector("#grocery-expiration"),
  groceryStorageType: document.querySelector("#grocery-storage-type"),
  groceryQuantity: document.querySelector("#grocery-quantity"),
  addGroceryItem: document.querySelector("#add-grocery-item"),
  groceryDraftList: document.querySelector("#grocery-draft-list"),
  groceryDraftHeader: document.querySelector("#grocery-draft-header"),
  groceryDraftCount: document.querySelector("#grocery-draft-count"),
  groceryDraftBulkOwner: document.querySelector("#grocery-draft-bulk-owner"),
  groceryOwner: document.querySelector("#grocery-owner"),
  groceryReceiptFile: document.querySelector("#grocery-receipt-file"),
  groceryReceiptUpload: document.querySelector("#grocery-receipt-upload"),
  receiptPayment: document.querySelector("#receipt-payment"),
  receiptUseAmount: document.querySelector("#receipt-use-amount"),
  receiptPaymentNotice: document.querySelector("#receipt-payment-notice"),
  fridgeStats: document.querySelector("#fridge-stats"),
  fridgeStatsPeriod: document.querySelector("#fridge-stats-period"),
  payer: document.querySelector("#payer"),
  splitParticipants: document.querySelector("#split-participants"),
  splitTotal: document.querySelector("#split-total"),
  memberList: document.querySelector("#member-list"),
  memberCount: document.querySelector("#member-count"),
  addMember: document.querySelector("#add-member"),
  memberBalances: document.querySelector("#member-balances"),
  transferCount: document.querySelector("#transfer-count"),
  transferList: document.querySelector("#transfer-list"),
  completedTransferCount: document.querySelector("#completed-transfer-count"),
  completedTransferList: document.querySelector("#completed-transfer-list"),
  expenseList: document.querySelector("#expense-list"),
  clearExpenses: document.querySelector("#clear-expenses"),
  monthlyCategoryTotals: document.querySelector("#monthly-category-totals"),
  fridgeCount: document.querySelector("#fridge-count"),
  fridgeSummary: document.querySelector("#fridge-summary"),
  fridgeExpiryThreshold: document.querySelector("#fridge-expiry-threshold"),
  fridgeEditDialog: document.querySelector("#fridge-edit-dialog"),
  fridgeEditTitle: document.querySelector("#fridge-edit-title"),
  fridgeEditForm: document.querySelector("#fridge-edit-form"),
  fridgeEditError: document.querySelector("#fridge-edit-error"),
  fridgeEditCancel: document.querySelector("#fridge-edit-cancel"),
  fridgeEditSave: document.querySelector("#fridge-edit-save"),
  fridgeDeleteRequest: document.querySelector("#fridge-delete-request"),
  fridgeDeletePanel: document.querySelector("#fridge-delete-panel"),
  fridgeDeleteMessage: document.querySelector("#fridge-delete-message"),
  fridgeDeleteError: document.querySelector("#fridge-delete-error"),
  fridgeDeleteCancel: document.querySelector("#fridge-delete-cancel"),
  fridgeDeleteConfirm: document.querySelector("#fridge-delete-confirm"),
  menuSuggestionButton: document.querySelector("#menu-suggestion-button"),
  menuSuggestionText: document.querySelector("#menu-suggestion-text"),
  fridgeList: document.querySelector("#fridge-list"),
  shoppingForm: document.querySelector("#shopping-form"),
  shoppingItemName: document.querySelector("#shopping-item-name"),
  shoppingCount: document.querySelector("#shopping-count"),
  shoppingList: document.querySelector("#shopping-list"),
  featureMenu: document.querySelector("#feature-menu"),
  dashboardGrid: document.querySelector("#dashboard-grid"),
  featurePageHeader: document.querySelector("#feature-page-header"),
  featureShortcuts: document.querySelectorAll(".feature-shortcuts a"),
  featurePageKicker: document.querySelector("#feature-page-kicker"),
  featurePageTitle: document.querySelector("#feature-page-title"),
  roomEntry: document.querySelector("#room-entry"),
  createRoom: document.querySelector("#create-room"),
  createdRoom: document.querySelector("#created-room"),
  createdRoomCode: document.querySelector("#created-room-code"),
  copyRoomCode: document.querySelector("#copy-room-code"),
  enterCreatedRoom: document.querySelector("#enter-created-room"),
  joinRoomForm: document.querySelector("#join-room-form"),
  roomCodeInput: document.querySelector("#room-code-input"),
  roomEntryNotice: document.querySelector("#room-entry-notice"),
  startDemoRoom: document.querySelector("#start-demo-room"),
  demoRoomNotice: document.querySelector("#demo-room-notice"),
  topbarRoom: document.querySelector("#topbar-room"),
  activeRoomCode: document.querySelector("#active-room-code"),
  leaveRoom: document.querySelector("#leave-room"),
};

let members = [];
let expenseCategories = [...DEFAULT_EXPENSE_CATEGORIES];
let expenses = [];
let settledExpenseIds = [];
let fridgeItems = [];
let expiryThresholdDays = Number(elements.fridgeExpiryThreshold.value);
let fridgeThresholdPending = false;
let fridgeEditItem;
let shoppingList = [];
let settlement;
let groceryDraftItems = [];
let receiptTotalAmount;
let fridgeStats = [];
let selectedParticipants = [];
let splitPercentages = {};
let activeRoomCode = "";
// 주인 칸을 직접 바꿨는지. 안 바꿨으면 결제한 사람을 따라간다.
let groceryOwnerTouched = false;

function formatWon(amount) {
  return `₩${wonFormatter.format(amount)}`;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// 수량은 1~99개 정수만 받는다 (서버 validate.js와 같은 규칙)
const MAX_FRIDGE_QUANTITY = 99;

function parseQuantity(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const quantity = Number(text);
  return quantity >= 1 && quantity <= MAX_FRIDGE_QUANTITY ? quantity : null;
}

function getItemQuantity(item) {
  return Number.isSafeInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;
}

function showNotice(message) {
  elements.stateNotice.textContent = message;
}

async function refreshState() {
  const roomCode = activeRoomCode;
  if (!roomCode) return;
  const state = await api.getState();
  if (roomCode !== activeRoomCode) return;
  const stats = await api.getFridgeStats(elements.fridgeStatsPeriod.value);
  if (roomCode !== activeRoomCode) return;
  if (expiryThresholdDays !== state.expiryThresholdDays) {
    elements.menuSuggestionText.textContent = "";
  }
  expiryThresholdDays = state.expiryThresholdDays;
  members = state.members;
  expenseCategories = state.categories ?? [...DEFAULT_EXPENSE_CATEGORIES];
  expenses = state.expenses;
  settledExpenseIds = state.settledExpenseIds;
  fridgeItems = state.fridgeItems;
  shoppingList = state.shoppingList;
  settlement = state.settlement;
  fridgeStats = stats;
  render();
}

async function runApiAction(action) {
  try {
    await action();
    await refreshState();
    showNotice("");
    return true;
  } catch (error) {
    showNotice(error.message);
    return false;
  }
}

async function saveMembers(nextMembers) {
  const rosterError = getRosterError(nextMembers);
  if (rosterError) {
    showNotice(rosterError);
    return;
  }
  const saved = await runApiAction(() => api.setMembers(nextMembers));
  if (saved) {
    selectedParticipants = [...nextMembers];
    splitPercentages = getEvenSplitPercentages(selectedParticipants);
    renderParticipantControls();
  }
}

function createElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function getRosterError(roster = members) {
  if (roster.length < 2 || roster.length > 4) {
    return "함께 사는 사람은 2~4명이어야 합니다.";
  }
  if (roster.some((name) => name.trim() === "")) {
    return "사람 이름을 비워 둘 수 없습니다.";
  }
  if (new Set(roster).size !== roster.length) {
    return "사람 이름은 서로 다르게 입력해 주세요.";
  }
  return "";
}

// 지출이나 완료한 송금에 이름이 있는 사람 (서버의 getMembersInRecords와 같은 규칙)
function getMembersInRecords() {
  const names = new Set();
  expenses.forEach((expense) => {
    names.add(expense.payer);
    (expense.participants ?? []).forEach((name) => names.add(name));
  });
  (settlement?.completedTransfers ?? []).forEach(({ from, to }) => {
    names.add(from);
    names.add(to);
  });
  return names;
}

function renderMemberEditor() {
  // 기록에 있는 사람만 잠그고, 지출이 있어도 새 사람은 추가할 수 있다
  const lockedNames = getMembersInRecords();
  elements.memberList.replaceChildren();
  elements.memberCount.textContent = `${members.length}명`;
  elements.addMember.disabled = members.length >= 4;

  members.forEach((name, index) => {
    const row = createElement("div", "member-edit-row");
    const input = createElement("input", "text-input");
    input.type = "text";
    input.maxLength = 30;
    input.value = name;
    input.setAttribute("aria-label", `${index + 1}번째 사람 이름`);
    const locked = lockedNames.has(name);
    input.disabled = locked;
    if (locked) input.title = "지출이나 송금 기록이 있어서 바꿀 수 없어요";
    row.append(input);

    const removeButton = createElement("button", "icon-button", "×");
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", `${name || `${index + 1}번째 사람`} 삭제`);
    removeButton.disabled = locked || members.length <= 2;
    removeButton.addEventListener("click", () => {
      const nextMembers = members.filter((_, memberIndex) => memberIndex !== index);
      void saveMembers(nextMembers);
    });
    row.append(removeButton);
    elements.memberList.append(row);
  });
}

// 주인 선택 칸에 "공용"(주인 없음)과 멤버 이름을 채운다.
function fillOwnerOptions(select, selected) {
  select.replaceChildren();
  const noOwner = createElement("option", "", "공용");
  noOwner.value = "";
  select.append(noOwner);
  members.forEach((name) => {
    const option = createElement("option", "", name);
    option.value = name;
    select.append(option);
  });
  select.value = selected === "" || members.includes(selected) ? selected : "";
}

function renderGroceryOwner() {
  const previous = elements.groceryOwner.value;
  fillOwnerOptions(elements.groceryOwner, groceryOwnerTouched ? previous : elements.payer.value);
}

function getEvenSplitPercentages(participants) {
  const baseBasisPoints = Math.floor(10000 / participants.length);
  const remainder = 10000 % participants.length;
  return Object.fromEntries(
    participants.map((name, index) => [
      name,
      (baseBasisPoints + (index < remainder ? 1 : 0)) / 100,
    ]),
  );
}

function updateSplitTotal() {
  const checked = Array.from(
    elements.splitParticipants.querySelectorAll('input[name="split"]:checked'),
  );
  const values = checked.map((checkbox) => {
    const input = checkbox.closest(".participant-option")
      ?.querySelector(".split-percent-input");
    const value = input?.value.trim() ?? "";
    if (value === "") return null;
    const percentage = Number(value);
    if (
      !Number.isFinite(percentage) ||
      percentage < 0 ||
      percentage > 100 ||
      Math.abs(percentage * 100 - Math.round(percentage * 100)) > 1e-8
    ) {
      return null;
    }
    return Math.round(percentage * 100);
  });
  const valid = values.length > 0 && values.every((value) => value !== null);
  const total = valid ? values.reduce((sum, value) => sum + value, 0) : 0;
  const matches = valid && total === 10000;
  elements.splitTotal.textContent = valid
    ? `비율 합계 ${(total / 100).toFixed(2)}% / 100%`
    : "참여자 비율을 모두 입력해 주세요.";
  elements.splitTotal.classList.toggle("is-invalid", !matches);
}

function renderParticipantControls() {
  // 다시 그려도 고른 결제자가 초기화되지 않게 기억해 둔다
  const previousPayer = elements.payer.value;
  elements.payer.replaceChildren();
  elements.splitParticipants.replaceChildren();

  selectedParticipants = members.filter((name) => selectedParticipants.includes(name));
  if (selectedParticipants.length === 0) {
    selectedParticipants = [...members];
    splitPercentages = getEvenSplitPercentages(selectedParticipants);
  } else {
    const defaults = getEvenSplitPercentages(selectedParticipants);
    splitPercentages = Object.fromEntries(
      selectedParticipants.map((name) => [
        name,
        splitPercentages[name] ?? defaults[name],
      ]),
    );
  }

  members.forEach((name, index) => {
    const payerOption = createElement("option", "", name || `이름 ${index + 1}`);
    payerOption.value = name;
    payerOption.selected = name === previousPayer;
    elements.payer.append(payerOption);

    const participant = createElement("div", "participant-option");
    const label = createElement("label", "participant-chip");
    const checkbox = createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "split";
    checkbox.value = name;
    checkbox.checked = selectedParticipants.includes(name);
    checkbox.id = `split-${index}`;
    const text = createElement("span", "", name || `이름 ${index + 1}`);
    label.append(checkbox, text);

    const percentageLabel = createElement("label", "split-percent-control");
    percentageLabel.htmlFor = `split-percentage-${index}`;
    const percentageInput = createElement("input", "split-percent-input");
    percentageInput.type = "number";
    percentageInput.min = "0";
    percentageInput.max = "100";
    percentageInput.step = "0.01";
    percentageInput.inputMode = "decimal";
    percentageInput.name = "splitPercentage";
    percentageInput.id = `split-percentage-${index}`;
    percentageInput.value = String(splitPercentages[name] ?? 0);
    percentageInput.disabled = !checkbox.checked;
    percentageInput.setAttribute("aria-label", `${name} 정산 비율`);
    percentageLabel.append(percentageInput, createElement("span", "", "%"));
    participant.append(label, percentageLabel);
    elements.splitParticipants.append(participant);
  });
  updateSplitTotal();
}

function renderExpenseCategories() {
  const selectedCategory = elements.expenseCategory.value;
  elements.expenseCategory.replaceChildren();
  expenseCategories.forEach((category) => {
    const option = createElement("option", "", category);
    option.value = category;
    elements.expenseCategory.append(option);
  });
  elements.expenseCategory.value = expenseCategories.includes(selectedCategory)
    ? selectedCategory
    : "기타";
}

function completeTransfer(from, to, amount) {
  if (
    typeof from !== "string" ||
    typeof to !== "string" ||
    from === to ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    showNotice("송금 완료 정보를 처리할 수 없습니다.");
    return;
  }

  void runApiAction(() => api.completeTransfer({ from, to, amount }));
}

function renderSettlement() {
  elements.memberBalances.replaceChildren();
  elements.transferList.replaceChildren();
  elements.completedTransferList.replaceChildren();

  try {
    const { balances, transfers, completedTransfers: completed } = settlement;
    elements.transferCount.textContent = `${transfers.length}건`;
    elements.completedTransferCount.textContent = `${completed.length}건`;

    members.forEach((name) => {
      const balance = balances[name] ?? 0;
      const row = createElement("div", "balance-row");
      const identity = createElement("div", "balance-name");
      identity.append(
        createElement("span", "avatar-dot", name.trim().slice(0, 1) || "?"),
        createElement("span", "", name),
      );
      const value = createElement("span", "balance-value");
      if (balance > 0) {
        value.classList.add("receivable");
        value.textContent = `받을 금액 ${formatWon(balance)}`;
      } else if (balance < 0) {
        value.classList.add("owed");
        value.textContent = `보낼 금액 ${formatWon(Math.abs(balance))}`;
      } else {
        value.classList.add("settled");
        value.textContent = "정산 완료";
      }
      row.append(identity, value);
      elements.memberBalances.append(row);
    });

    if (transfers.length === 0) {
      elements.transferList.append(
        createElement(
          "p",
          "empty-state",
          expenses.length === 0
            ? "장보기를 기록하면 필요한 송금만 모아 보여드려요."
            : "대기 중인 송금이 없어요. 새 지출이 생기면 여기에 표시됩니다.",
        ),
      );
    } else {
      transfers.forEach(({ from, to, amount }) => {
        const row = createElement("div", "transfer-row");
        const route = createElement("div", "transfer-route");
        route.append(
          createElement("span", "transfer-from", from),
          createElement("span", "transfer-arrow", "→"),
          createElement("span", "transfer-to", to),
        );
        const actions = createElement("div", "transfer-actions");
        actions.append(createElement("span", "transfer-amount", formatWon(amount)));
        const completeButton = createElement("button", "small-action-button", "이 송금 완료");
        completeButton.type = "button";
        completeButton.setAttribute(
          "aria-label",
          `${from}에서 ${to}에게 ${formatWon(amount)} 송금 완료 처리`,
        );
        completeButton.addEventListener("click", () => {
          completeTransfer(from, to, amount);
        });
        actions.append(completeButton);
        row.append(route, actions);
        elements.transferList.append(row);
      });
    }

    if (completed.length === 0) {
      elements.completedTransferList.append(
        createElement("p", "empty-state", "송금을 완료하면 여기에 기록돼요."),
      );
    } else {
      [...completed].reverse().forEach((transfer) => {
        const row = createElement("div", "transfer-row completed-transfer-row");
        const route = createElement("div", "transfer-route");
        route.append(
          createElement("span", "transfer-from", transfer.from),
          createElement("span", "transfer-arrow", "→"),
          createElement("span", "transfer-to", transfer.to),
        );
        const completedAt = new Date(transfer.completedAt);
        const dateLabel = Number.isNaN(completedAt.getTime())
          ? ""
          : completedAt.toLocaleDateString("ko-KR");
        const amount = createElement("span", "transfer-amount", formatWon(transfer.amount));
        const meta = createElement(
          "span",
          "completed-transfer-meta",
          `${dateLabel}${dateLabel ? " · " : ""}완료`,
        );
        const details = createElement("div", "completed-transfer-details");
        details.append(amount, meta);
        row.append(route, details);
        elements.completedTransferList.append(row);
      });
    }
  } catch (error) {
    elements.transferCount.textContent = "계산 오류";
    elements.memberBalances.append(
      createElement("p", "empty-state", "정산 결과를 계산하지 못했습니다."),
    );
    elements.transferList.append(
      createElement("p", "empty-state", error.message),
    );
  }
}

function renderExpenses() {
  elements.expenseList.replaceChildren();
  elements.clearExpenses.hidden = expenses.length === 0;

  if (expenses.length === 0) {
    elements.expenseList.append(
      createElement("p", "empty-state", "아직 지출 내역이 없어요. 첫 지출을 기록해 보세요."),
    );
    return;
  }

  [...expenses].reverse().forEach((expense) => {
    const row = createElement("article", "expense-row");
    const info = createElement("div", "expense-info");
    info.append(createElement("p", "expense-title", expense.title));
    const date = new Date(expense.createdAt);
    const dateLabel = Number.isNaN(date.getTime())
      ? ""
      : `${date.toLocaleDateString("ko-KR")} · `;
    const participantsLabel = expense.splitPercentages
      ? expense.participants
          .map((name) => `${name} ${expense.splitPercentages[name]}%`)
          .join(", ")
      : expense.participants.join(", ");
    info.append(
      createElement(
        "p",
        "expense-meta",
        `${expense.category ?? "기타"} · ${dateLabel}${expense.payer} 결제 · ${
            participantsLabel
        } 부담${
          expense.groceryItems?.length
            ? ` · 식품 ${expense.groceryItems.join(", ")}`
            : ""
        }`,
      ),
    );

    const right = createElement("div", "expense-right");
    const expenseDetails = createElement("div", "expense-details");
    const settled = settledExpenseIds.includes(expense.id);
    expenseDetails.append(
      createElement(
        "span",
        `expense-status ${settled ? "is-settled" : "is-pending"}`,
        settled ? "정산 완료" : "정산 대기",
      ),
      createElement("span", "expense-amount", formatWon(expense.amount)),
    );
    right.append(expenseDetails);
    const deleteButton = createElement("button", "delete-expense", "×");
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", `${expense.title} 지출 삭제`);
    deleteButton.addEventListener("click", () => {
      void runApiAction(() => api.deleteExpense(expense.id));
    });
    right.append(deleteButton);
    row.append(info, right);
    elements.expenseList.append(row);
  });
}

function renderMonthlyCategoryTotals() {
  elements.monthlyCategoryTotals.replaceChildren();

  const monthlyTotals = calculateMonthlySpendingSummary(expenses, expenseCategories);

  if (monthlyTotals.length === 0) {
    elements.monthlyCategoryTotals.append(
      createElement("p", "empty-state", "월별로 집계할 지출 내역이 없어요."),
    );
    return;
  }

  monthlyTotals.forEach(({ month: monthKey, categories, total, changeFromPreviousMonth }) => {
    const month = createElement("article", "monthly-category-month");
    const [year, monthNumber] = monthKey.split("-");
    month.append(
      createElement("h3", "monthly-category-heading", `${year}년 ${Number(monthNumber)}월`),
    );

    const summary = createElement("div", "monthly-spending-summary");
    let comparison = "전월 기록 없음";
    if (changeFromPreviousMonth === 0n) {
      comparison = "전월과 동일";
    } else if (changeFromPreviousMonth !== null) {
      const increased = changeFromPreviousMonth > 0n;
      const amount = increased ? changeFromPreviousMonth : -changeFromPreviousMonth;
      comparison = `전월보다 ${formatWon(amount)} ${increased ? "증가" : "감소"}`;
    }
    const labels = createElement("div", "monthly-spending-labels");
    labels.append(
      createElement("span", "monthly-category-name", "총 지출"),
      createElement("p", "monthly-spending-comparison", comparison),
    );
    summary.append(labels, createElement("strong", "monthly-spending-total", formatWon(total)));
    month.append(summary);

    const rows = createElement("div", "monthly-category-rows");
    categories.forEach(({ category, amount }) => {
      const row = createElement("div", "monthly-category-row");
      row.append(
        createElement("span", "monthly-category-name", category),
        createElement(
          "span",
          "monthly-category-amount",
          formatWon(amount),
        ),
      );
      rows.append(row);
    });
    month.append(rows);
    elements.monthlyCategoryTotals.append(month);
  });
}

function renderGroceryDrafts() {
  const count = groceryDraftItems.length;
  elements.groceryDraftHeader.hidden = count === 0;
  elements.groceryDraftCount.textContent = count > 0 ? `등록 대기 ${count}개` : "";
  const showBulkOwner = count > 1;
  const bulkOwner = elements.groceryDraftBulkOwner;
  bulkOwner.hidden = !showBulkOwner;
  if (showBulkOwner) {
    fillOwnerOptions(bulkOwner, "");
    const placeholder = createElement("option", "", "주인 일괄 변경");
    placeholder.disabled = true;
    bulkOwner.prepend(placeholder);
    bulkOwner.selectedIndex = 0;
  }

  elements.groceryDraftList.replaceChildren();
  groceryDraftItems.forEach((item, index) => {
    const row = createElement("div", "grocery-draft-row");
    const name = createElement("input", "grocery-draft-field grocery-draft-name");
    name.type = "text";
    name.value = item.name;
    name.maxLength = 50;
    name.placeholder = "품목명";
    name.required = true;
    name.setAttribute("aria-label", `${index + 1}번째 품목명`);
    name.addEventListener("input", () => {
      item.name = name.value;
      removeButton.setAttribute("aria-label", `${name.value || `${index + 1}번째`} 품목 빼기`);
    });
    name.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) event.preventDefault();
    });

    const storage = createElement("button", "grocery-draft-field grocery-draft-storage");
    storage.type = "button";
    const renderStorage = () => {
      const roomTemperature = item.storageType === "room-temperature";
      storage.textContent = roomTemperature ? "실온 보관" : "냉장 보관";
      storage.setAttribute("aria-label", `${storage.textContent}, 누르면 ${roomTemperature ? "냉장" : "실온"}으로 변경`);
    };
    storage.addEventListener("click", () => {
      item.storageType = item.storageType === "room-temperature" ? "refrigerated" : "room-temperature";
      renderStorage();
    });
    renderStorage();

    const date = createElement("input", "grocery-draft-field grocery-draft-date");
    date.type = "date";
    date.value = item.expirationDate;
    date.max = "9999-12-31";
    date.setAttribute("aria-label", `${index + 1}번째 품목 소비기한 (선택)`);
    date.addEventListener("input", () => {
      item.expirationDate = date.value;
    });

    const quantity = createElement("input", "grocery-draft-field grocery-draft-quantity");
    quantity.type = "number";
    quantity.min = "1";
    quantity.max = String(MAX_FRIDGE_QUANTITY);
    quantity.step = "1";
    quantity.inputMode = "numeric";
    quantity.required = true;
    quantity.value = String(item.quantity ?? 1);
    quantity.setAttribute("aria-label", `${index + 1}번째 품목 수량`);
    quantity.addEventListener("input", () => {
      item.quantity = quantity.value;
    });

    const removeButton = createElement("button", "delete-expense", "×");
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", `${item.name} 품목 빼기`);
    removeButton.addEventListener("click", () => {
      groceryDraftItems = groceryDraftItems.filter((_, itemIndex) => itemIndex !== index);
      renderGroceryDrafts();
    });

    const owner = createElement("select", "grocery-draft-field grocery-draft-owner select-input");
    owner.setAttribute("aria-label", `${index + 1}번째 품목 주인`);
    fillOwnerOptions(owner, item.owner);
    item.owner = owner.value;
    owner.addEventListener("change", () => {
      item.owner = owner.value;
    });

    row.append(name, quantity, date, storage, owner, removeButton);
    elements.groceryDraftList.append(row);
  });
}

function isShoppingItemListed(name) {
  const normalizedName = name.trim().toLocaleLowerCase("ko-KR");
  return shoppingList.some(
    (item) => item.name.trim().toLocaleLowerCase("ko-KR") === normalizedName,
  );
}

function renderFridge() {
  elements.fridgeList.replaceChildren();
  const availableItems = fridgeItems.filter((item) => item.status === "available");
  const expiredCount = availableItems.filter((item) => item.expiry.status === "expired").length;
  const soonCount = availableItems.filter((item) => item.expiry.status === "soon").length;
  elements.fridgeExpiryThreshold.value = String(expiryThresholdDays);
  elements.fridgeExpiryThreshold.disabled = fridgeThresholdPending;
  elements.fridgeCount.textContent = `${availableItems.length}개 보관 중`;
  elements.fridgeSummary.textContent =
    `${soonCount ? `임박 ${soonCount}개` : "임박 식품 없음"} · ${
      expiredCount ? `기한 확인 ${expiredCount}개` : "기한 지난 식품 없음"
    }`;

  if (fridgeItems.length === 0) {
    elements.fridgeList.append(
      createElement(
        "p",
        "empty-state",
        "식품을 등록하면 이곳에서 함께 관리할 수 있어요.",
      ),
    );
    return;
  }

  const sortedItems = [...availableItems, ...fridgeItems.filter((item) => item.status !== "available")];
  sortedItems.forEach((item) => {
    const row = createElement("article", "fridge-item");
    const details = createElement("div", "fridge-item-details");
    const nameLine = createElement("div", "fridge-item-name-line");
    nameLine.append(createElement("p", "fridge-item-name", item.name));
    const storageType = item.storageType ?? "refrigerated";
    nameLine.append(
      createElement(
        "span",
        `storage-badge ${storageType === "room-temperature" ? "storage-room" : "storage-cold"}`,
        storageType === "room-temperature" ? "실온 보관" : "냉장 보관",
      ),
    );
    const quantity = getItemQuantity(item);
    if (item.status === "available") {
      nameLine.append(createElement("span", "quantity-badge", `${quantity}개`));
    }
    details.append(nameLine);
    const purchasedAt = new Date(item.purchasedAt);
    const purchasedDate = Number.isNaN(purchasedAt.getTime())
      ? ""
      : purchasedAt.toLocaleDateString("ko-KR");
    const metadata = [
      purchasedDate ? `${purchasedDate} 구매` : "",
      item.expirationDate ? `${item.expirationDate}까지` : "기한 미입력",
      item.owner || "공용",
    ].filter(Boolean).join(" · ");
    details.append(createElement("p", "fridge-item-meta", metadata));

    const actions = createElement("div", "fridge-item-actions");
    if (item.status === "available") {
      const { status, daysLeft } = item.expiry;
      const expiryLabels = {
        expired: "폐기 확인",
        soon: daysLeft === 0 ? "오늘까지" : `${daysLeft}일 남음`,
        fresh: "여유",
        unknown: "기한 미입력",
      };
      nameLine.append(createElement("span", `expiry-badge expiry-${status}`, expiryLabels[status]));

      if (quantity > 1) {
        const consumeOneButton = createElement("button", "small-action-button", "1개 먹음");
        consumeOneButton.type = "button";
        consumeOneButton.setAttribute("aria-label", `${item.name} 1개 먹음, 남은 수량 ${quantity}개`);
        consumeOneButton.addEventListener("click", () => {
          consumeOneButton.disabled = true;
          void runApiAction(() => api.consumeFridgeItem(item.id, 1)).finally(() => {
            consumeOneButton.disabled = false;
          });
        });
        actions.append(consumeOneButton);
      }

      const consumeButton = createElement("button", "small-action-button", quantity > 1 ? "모두 먹음" : "다 먹음");
      consumeButton.type = "button";
      consumeButton.addEventListener("click", () => {
        updateFridgeItemStatus(item.id, "consumed");
      });
      actions.append(consumeButton);

      const discardButton = createElement("button", "small-action-button discard-action", "폐기");
      discardButton.type = "button";
      discardButton.addEventListener("click", () => {
        updateFridgeItemStatus(item.id, "discarded");
      });
      actions.append(discardButton);
    } else {
      nameLine.append(
        createElement(
          "span",
          `expiry-badge ${item.status === "consumed" ? "expiry-consumed" : "expiry-discarded"}`,
          item.status === "consumed" ? "다 먹음" : "폐기",
        ),
      );
      const cancelButton = createElement("button", "small-action-button", "취소");
      cancelButton.type = "button";
      cancelButton.setAttribute("aria-label", `${item.name} 상태 변경 취소`);
      cancelButton.addEventListener("click", () => {
        updateFridgeItemStatus(item.id, "available");
      });
      actions.append(cancelButton);

      const restockButton = createElement("button", "small-action-button", "다음 장보기에 담기");
      restockButton.type = "button";
      restockButton.addEventListener("click", () => {
        if (isShoppingItemListed(item.name)) {
          showNotice("이미 장보기 목록에 있는 품목입니다.");
          return;
        }
        void runApiAction(() => api.addShoppingItem(item.name));
      });
      actions.append(restockButton);
    }

    const editButton = createElement("button", "small-action-button", "수정");
    editButton.type = "button";
    editButton.setAttribute("aria-label", `${item.name} 수정`);
    editButton.addEventListener("click", () => openFridgeEditor(item));
    actions.append(editButton);
    row.append(details, actions);
    elements.fridgeList.append(row);
  });
}

function showFridgeDeleteConfirmation(confirming) {
  elements.fridgeEditTitle.textContent = confirming ? "식품 삭제" : "식품 수정";
  elements.fridgeEditForm.hidden = confirming;
  elements.fridgeDeletePanel.hidden = !confirming;
  if (confirming) {
    elements.fridgeEditDialog.setAttribute("aria-describedby", "fridge-delete-message");
  } else {
    elements.fridgeEditDialog.removeAttribute("aria-describedby");
  }
}

function openFridgeEditor(item) {
  const fields = elements.fridgeEditForm.elements;
  fields.name.value = item.name;
  fields.expirationDate.value = item.expirationDate ?? "";
  fields.quantity.value = String(getItemQuantity(item));
  // 다 먹음·폐기한 식품은 수량을 바꿀 수 없다. 취소해서 보관 중으로 되돌린 뒤 수정한다.
  fields.quantity.disabled = item.status !== "available";
  fields.quantity.title = fields.quantity.disabled
    ? "보관 중인 식품만 수량을 바꿀 수 있어요. 먼저 취소를 눌러 주세요."
    : "";
  fields.storageType.value = item.storageType ?? "refrigerated";
  fillOwnerOptions(fields.owner, item.owner ?? "");
  fridgeEditItem = { id: item.id, initial: Object.fromEntries(new FormData(elements.fridgeEditForm)) };
  elements.fridgeEditError.textContent = "";
  showFridgeDeleteConfirmation(false);
  elements.fridgeEditDialog.showModal();
}

async function applyFridgeEdit(action, errorMessage) {
  const edit = fridgeEditItem;
  if (!edit || elements.fridgeEditSave.disabled) return;

  const controls = [
    elements.fridgeEditSave, elements.fridgeEditCancel, elements.fridgeDeleteRequest,
    elements.fridgeDeleteConfirm, elements.fridgeDeleteCancel,
  ];
  errorMessage.textContent = "";
  controls.forEach((button) => { button.disabled = true; });
  try {
    await action(edit.id);
    if (fridgeEditItem === edit) elements.fridgeEditDialog.close();
    await refreshState().catch((error) => showNotice(error.message));
  } catch (error) {
    if (fridgeEditItem === edit) errorMessage.textContent = error.message;
  } finally {
    controls.forEach((button) => { button.disabled = false; });
  }
}

// 계산 규칙 5번: 사람별 냉장고 점유 (서버 GET /api/fridge/stats 결과를 보여준다)
function renderFridgeStats() {
  elements.fridgeStats.replaceChildren();
  if (fridgeStats.every((row) => row.total === 0)) {
    elements.fridgeStats.append(
      createElement(
        "p",
        "empty-state",
        elements.fridgeStatsPeriod.value === "all"
          ? "식품을 등록하면 사람별 기록이 여기에 쌓여요."
          : "이 기간에는 기록이 없어요.",
      ),
    );
    return;
  }
  fridgeStats.forEach((row) => {
    const line = createElement("div", "fridge-stats-row");
    const info = createElement("div", "fridge-stats-info");
    info.append(
      createElement("span", "fridge-stats-name", row.name),
      createElement(
        "span",
        "fridge-stats-counts",
        `등록 ${row.total} · 보관 중 ${row.available} · 다 먹음 ${row.consumed} · 폐기 ${row.discarded}`,
      ),
    );
    const rate = createElement(
      "span",
      `fridge-stats-rate${row.discardRate !== null && row.discardRate >= 50 ? " is-high" : ""}`,
      row.discardRate === null ? "폐기율 -" : `폐기율 ${row.discardRate}%`,
    );
    line.append(info, rate);
    elements.fridgeStats.append(line);
  });
}

function updateFridgeItemStatus(itemId, status) {
  void runApiAction(() => api.setFridgeStatus(itemId, status));
}

function renderShoppingList() {
  elements.shoppingList.replaceChildren();
  elements.shoppingCount.textContent = `${shoppingList.length}개`;

  if (shoppingList.length === 0) {
    elements.shoppingList.append(
      createElement("p", "empty-state", "다음에 필요한 품목을 미리 담아두세요."),
    );
    return;
  }

  shoppingList.forEach((item) => {
    const row = createElement("div", "shopping-item");
    row.append(createElement("span", "shopping-item-name", item.name));
    const removeButton = createElement("button", "delete-expense", "×");
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", `${item.name} 장보기 목록에서 삭제`);
    removeButton.addEventListener("click", () => {
      void runApiAction(() => api.deleteShoppingItem(item.id));
    });
    row.append(removeButton);
    elements.shoppingList.append(row);
  });
}

function render() {
  renderMemberEditor();
  renderParticipantControls();
  renderExpenseCategories();
  renderGroceryOwner();
  renderSettlement();
  renderExpenses();
  renderMonthlyCategoryTotals();
  renderGroceryDrafts();
  renderFridge();
  renderFridgeStats();
  renderShoppingList();
}

async function enterRoom(code, notice = elements.roomEntryNotice) {
  let enteringCode;
  try {
    const room = await api.validateRoom(code.toUpperCase());
    enteringCode = room.code;
    activeRoomCode = enteringCode;
    api.setRoomCode(enteringCode);
    await refreshState();
    if (activeRoomCode !== enteringCode) return;
    localStorage.setItem("moasseum-active-room", enteringCode);
    window.location.hash = "";
    elements.roomEntryNotice.textContent = "";
    elements.demoRoomNotice.textContent = "";
    showFeaturePage();
    showNotice("");
  } catch (error) {
    if (enteringCode && activeRoomCode === enteringCode) {
      activeRoomCode = "";
      api.setRoomCode("");
    }
    notice.textContent = error.message;
  }
}

function showFeaturePage() {
  const route = window.location.hash.replace("#", "");
  for (const link of elements.featureShortcuts) {
    if (activeRoomCode && link.hash === window.location.hash) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }

  const routes = {
    expenses: {
      kicker: "EXPENSE & SETTLEMENT",
      title: "공동 비용 및 정산",
    },
    fridge: {
      kicker: "FOOD & FRIDGE",
      title: "식품 및 냉장고",
    },
    household: {
      kicker: "SHOPPING & ROOMMATES",
      title: "장보기 및 구성원",
    },
  };

  if (!activeRoomCode) {
    elements.roomEntry.hidden = false;
    elements.featureMenu.hidden = true;
    elements.featurePageHeader.hidden = true;
    elements.dashboardGrid.hidden = true;
    elements.topbarRoom.hidden = true;
    window.scrollTo({ top: 0 });
    return;
  }

  elements.topbarRoom.hidden = false;
  elements.activeRoomCode.textContent = activeRoomCode;
  elements.roomEntry.hidden = true;

  if (!routes[route]) {
    elements.featureMenu.hidden = false;
    elements.featurePageHeader.hidden = true;
    elements.dashboardGrid.hidden = true;
    window.scrollTo({ top: 0 });
    return;
  }

  elements.featureMenu.hidden = true;
  elements.featurePageHeader.hidden = false;
  elements.dashboardGrid.hidden = false;
  elements.featurePageKicker.textContent = routes[route].kicker;
  elements.featurePageTitle.textContent = routes[route].title;

  const expenseCard = document.querySelector(".expense-card");
  const groceryCard = document.querySelector(".grocery-card");
  const settlementCard = document.querySelector(".settlement-card");
  const historyCard = document.querySelector(".history-card");
  const monthlyCard = document.querySelector(".monthly-summary-card");
  const fridgeCard = document.querySelector(".fridge-card");
  const fridgeStatsCard = document.querySelector(".fridge-stats-card");
  const shoppingCard = document.querySelector(".shopping-card");
  const membersCard = document.querySelector(".members-card");
  const formGrid = document.querySelector(".shopping-form-grid");

  [
    expenseCard,
    groceryCard,
    settlementCard,
    historyCard,
    monthlyCard,
    fridgeCard,
    fridgeStatsCard,
    shoppingCard,
    membersCard,
  ].forEach((card) => {
    if (card) card.hidden = true;
  });

  if (route === "expenses") {
    formGrid.classList.add("expense-route");
    formGrid.classList.remove("fridge-route");
    formGrid.hidden = false;
    groceryCard.hidden = true;
    expenseCard.hidden = false;
    settlementCard.hidden = false;
    historyCard.hidden = false;
    monthlyCard.hidden = false;
  } else if (route === "fridge") {
    formGrid.classList.add("fridge-route");
    formGrid.classList.remove("expense-route");
    formGrid.hidden = false;
    expenseCard.hidden = true;
    groceryCard.hidden = false;
    fridgeCard.hidden = false;
    fridgeStatsCard.hidden = false;
  } else {
    formGrid.classList.remove("expense-route", "fridge-route");
    formGrid.hidden = true;
    shoppingCard.hidden = false;
    membersCard.hidden = false;
  }

  window.scrollTo({ top: 0 });
}

elements.memberList.addEventListener("input", (event) => {
  if (!(event.target instanceof HTMLInputElement)) {
    return;
  }
  members = Array.from(
    elements.memberList.querySelectorAll('input[type="text"]'),
    (input) => input.value.trim(),
  );
  selectedParticipants = [...members];
  splitPercentages = getEvenSplitPercentages(selectedParticipants);
  renderParticipantControls();

  const rosterError = getRosterError();
  if (rosterError) {
    showNotice(rosterError);
    return;
  }
  showNotice("");
});

elements.splitParticipants.addEventListener("change", (event) => {
  if (
    !(event.target instanceof HTMLInputElement) ||
    event.target.name !== "split"
  ) {
    return;
  }
  const nextParticipants = Array.from(
    elements.splitParticipants.querySelectorAll('input[name="split"]:checked'),
    (checkbox) => checkbox.value,
  );
  if (nextParticipants.length === 0) {
    event.target.checked = true;
    showNotice("정산에 포함할 사람을 한 명 이상 선택해 주세요.");
    return;
  }
  selectedParticipants = nextParticipants;
  splitPercentages = getEvenSplitPercentages(selectedParticipants);
  renderParticipantControls();
  showNotice("");
});

elements.splitParticipants.addEventListener("input", (event) => {
  if (
    !(event.target instanceof HTMLInputElement) ||
    event.target.name !== "splitPercentage"
  ) {
    return;
  }
  const participant = event.target.closest(".participant-option");
  const checkbox = participant?.querySelector('input[name="split"]');
  if (checkbox) {
    splitPercentages[checkbox.value] =
      event.target.value.trim() === "" ? "" : Number(event.target.value);
  }
  updateSplitTotal();
});

elements.memberList.addEventListener("change", () => {
  void saveMembers(members);
});

elements.addMember.addEventListener("click", () => {
  if (members.length >= 4) {
    return;
  }

  let suffix = 1;
  let name = `룸메이트 ${suffix}`;
  while (members.includes(name)) {
    suffix += 1;
    name = `룸메이트 ${suffix}`;
  }
  void saveMembers([...members, name]);
});

elements.amountQuickButtons.addEventListener("click", (event) => {
  const button = event.target.closest("[data-amount-increment]");
  if (!button) {
    return;
  }

  const increment = Number(button.dataset.amountIncrement);
  const amount = Number(elements.expenseAmount.value || 0) + increment;
  if (!Number.isSafeInteger(amount)) {
    showNotice("금액은 안전한 정수 범위에서만 변경할 수 있습니다.");
    return;
  }
  elements.expenseAmount.value = String(amount);
  showNotice("");
});

elements.deleteExpenseCategory.addEventListener("click", () => {
  const category = elements.expenseCategory.value;
  if (!category) {
    showNotice("삭제할 카테고리를 골라 주세요.");
    return;
  }
  void runApiAction(() => api.deleteExpenseCategory(category)).then((deleted) => {
    if (deleted) showNotice(`${category} 카테고리를 삭제했습니다.`);
  });
});

elements.addExpenseCategory.addEventListener("click", () => {
  const category = elements.newExpenseCategory.value.trim();
  if (category === "") {
    showNotice("추가할 카테고리 이름을 입력해 주세요.");
    elements.newExpenseCategory.focus();
    return;
  }
  if (expenseCategories.includes(category)) {
    showNotice("이미 등록된 카테고리입니다.");
    elements.newExpenseCategory.focus();
    return;
  }

  void runApiAction(() => api.addExpenseCategory(category)).then((saved) => {
    if (saved) {
      elements.expenseCategory.value = category;
      elements.newExpenseCategory.value = "";
    }
  });
});

elements.payer.addEventListener("change", () => {
  if (!groceryOwnerTouched) elements.groceryOwner.value = elements.payer.value;
});

elements.groceryOwner.addEventListener("change", () => {
  groceryOwnerTouched = true;
});

elements.groceryDraftBulkOwner.addEventListener("change", () => {
  const picker = elements.groceryDraftBulkOwner;
  if (picker.selectedIndex <= 0 || groceryDraftItems.length < 2) return;

  const owner = picker.value;
  for (const item of groceryDraftItems) item.owner = owner;
  for (const select of elements.groceryDraftList.querySelectorAll(".grocery-draft-owner")) {
    select.value = owner;
  }

  picker.selectedIndex = 0;
});

elements.groceryReceiptUpload.addEventListener("click", () => elements.groceryReceiptFile.click());
elements.groceryReceiptFile.addEventListener("change", async () => {
  const file = elements.groceryReceiptFile.files?.[0];
  if (!file || elements.groceryReceiptUpload.disabled) return;

  const roomCode = activeRoomCode;
  const { groceryReceiptUpload: button } = elements;
  const buttonText = button.textContent;
  const storageType = elements.groceryStorageType.value;
  const owner = elements.groceryOwner.value;
  button.disabled = true;
  button.textContent = "영수증 인식 중...";
  elements.receiptPayment.hidden = true;
  try {
    const receipt = await api.extractReceipt(file);
    if (roomCode === activeRoomCode) applyReceipt(receipt, storageType, owner);
  } catch (error) {
    if (roomCode === activeRoomCode) showNotice(error.message);
  } finally {
    elements.groceryReceiptFile.value = "";
    button.disabled = false;
    button.textContent = buttonText;
  }
});

function applyReceipt(receipt, storageType, owner) {
  receiptTotalAmount = receipt.totalAmount;
  if (Number.isSafeInteger(receiptTotalAmount) && receiptTotalAmount > 0) {
    elements.receiptUseAmount.textContent = `${formatWon(receiptTotalAmount)}을 지출 금액에 넣기`;
    const totalsMismatch = receipt.validation?.totalsMatch === false;
    elements.receiptPaymentNotice.hidden = !totalsMismatch;
    elements.receiptPaymentNotice.textContent = totalsMismatch
      ? "품목 합계와 결제액이 달라요. 영수증의 결제액을 확인해 주세요."
      : "";
    elements.receiptPayment.hidden = false;
  }

  if (receipt.items.length === 0) {
    showNotice("영수증에서 등록할 식품을 찾지 못했습니다.");
    return;
  }
  const items = receipt.items.map(({ name }) => ({
    name,
    expirationDate: "",
    storageType,
    owner,
    category: "",
  }));
  groceryDraftItems = [...groceryDraftItems, ...items];
  renderGroceryDrafts();
  showNotice(`${items.length}개 품목을 등록 대기 목록에 추가했어요. 확인한 뒤 냉장고에 등록을 눌러 주세요.`);
}

elements.receiptUseAmount.addEventListener("click", () => {
  elements.expenseAmount.value = receiptTotalAmount;
  showNotice(
    elements.receiptPaymentNotice.hidden
      ? `영수증의 결제 금액 ${formatWon(receiptTotalAmount)}을 입력했어요. 등록 전에 확인해 주세요.`
      : elements.receiptPaymentNotice.textContent,
  );
  window.addEventListener("hashchange", () => elements.expenseAmount.focus(), { once: true });
  window.location.hash = "expenses";
});

elements.addGroceryItem.addEventListener("click", () => {
  const name = elements.groceryName.value.trim();
  if (name === "") {
    showNotice("냉장고에 추가할 식품 이름을 입력해 주세요.");
    elements.groceryName.focus();
    return;
  }
  const quantity = parseQuantity(elements.groceryQuantity.value);
  if (quantity === null) {
    showNotice(`수량은 1~${MAX_FRIDGE_QUANTITY} 사이의 정수로 입력해 주세요.`);
    elements.groceryQuantity.focus();
    return;
  }

  groceryDraftItems = [
    ...groceryDraftItems,
    {
      name,
      quantity,
      expirationDate: elements.groceryExpiration.value,
      storageType: elements.groceryStorageType.value,
      owner: elements.groceryOwner.value,
      category: "",
    },
  ];
  elements.groceryName.value = "";
  elements.groceryExpiration.value = "";
  elements.groceryQuantity.value = "1";
  showNotice("");
  renderGroceryDrafts();
  elements.groceryName.focus();
});

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = elements.expenseName.value.trim();
  const rosterError = getRosterError();
  if (rosterError) {
    showNotice(rosterError);
    return;
  }

  const amount = Number(elements.expenseAmount.value);
  const payer = elements.payer.value;
  const participants = Array.from(
    elements.splitParticipants.querySelectorAll('input[name="split"]:checked'),
    (checkbox) => checkbox.value,
  );
  const percentages = {};
  for (const checkbox of elements.splitParticipants.querySelectorAll(
    'input[name="split"]:checked',
  )) {
    const input = checkbox.closest(".participant-option")
      ?.querySelector(".split-percent-input");
    percentages[checkbox.value] =
      input?.value.trim() === "" ? NaN : Number(input?.value);
  }

  if (title === "") {
    showNotice("지출 내용을 입력해 주세요.");
    elements.expenseName.focus();
    return;
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    showNotice("금액은 1원 이상의 정수로 입력해 주세요.");
    elements.expenseAmount.focus();
    return;
  }
  if (participants.length === 0) {
    showNotice("부담할 사람을 한 명 이상 선택해 주세요.");
    return;
  }

  try {
    calculateShares(amount, participants, payer, percentages);
  } catch (error) {
    showNotice(error.message);
    return;
  }

  const expense = {
    title,
    amount,
    category: elements.expenseCategory.value,
    payer,
    participants,
    splitPercentages: percentages,
  };
  void runApiAction(async () => {
    await api.addExpense(expense);
    elements.form.reset();
  });
});

elements.groceryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (groceryDraftItems.length === 0) {
    showNotice("등록할 식품을 먼저 추가해 주세요.");
    elements.groceryName.focus();
    return;
  }

  const invalidNameIndex = groceryDraftItems.findIndex(({ name }) => name.trim().length === 0 || name.trim().length > 50);
  if (invalidNameIndex !== -1) {
    showNotice("품목명을 1~50자로 입력해 주세요.");
    elements.groceryDraftList.children[invalidNameIndex].querySelector(".grocery-draft-name").focus();
    return;
  }
  const invalidQuantityIndex = groceryDraftItems.findIndex(({ quantity }) => parseQuantity(quantity ?? 1) === null);
  if (invalidQuantityIndex !== -1) {
    showNotice(`수량은 1~${MAX_FRIDGE_QUANTITY} 사이의 정수로 입력해 주세요.`);
    elements.groceryDraftList.children[invalidQuantityIndex].querySelector(".grocery-draft-quantity").focus();
    return;
  }
  for (const date of elements.groceryDraftList.querySelectorAll('input[type="date"]')) {
    if (!date.reportValidity()) return;
  }

  const items = groceryDraftItems.map(({ name, quantity, expirationDate, storageType, owner }) => ({
    name: name.trim(),
    quantity: parseQuantity(quantity ?? 1),
    expirationDate,
    storageType,
    owner,
  }));
  void runApiAction(async () => {
    await api.addFridgeItems(items);
    elements.groceryForm.reset();
    groceryDraftItems = [];
    groceryOwnerTouched = false;
    renderGroceryDrafts();
  });
});

// 기간을 바꾸면 사람별 냉장고 기록만 다시 받아온다
elements.fridgeStatsPeriod.addEventListener("change", async () => {
  try {
    fridgeStats = await api.getFridgeStats(elements.fridgeStatsPeriod.value);
    renderFridgeStats();
  } catch (error) {
    showNotice(error.message);
  }
});

elements.shoppingForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = elements.shoppingItemName.value.trim();
  if (!name) {
    showNotice("장보기 목록에 추가할 품목을 입력해 주세요.");
    return;
  }
  if (isShoppingItemListed(name)) {
    showNotice("이미 장보기 목록에 있는 품목입니다.");
    return;
  }
  void runApiAction(async () => {
    await api.addShoppingItem(name);
    elements.shoppingItemName.value = "";
  });
});

elements.clearExpenses.addEventListener("click", () => {
  if (expenses.length === 0 || !window.confirm("모든 지출 기록을 삭제할까요?")) {
    return;
  }
  void runApiAction(() => api.clearExpenses());
});

elements.createRoom.addEventListener("click", async () => {
  elements.createRoom.disabled = true;
  elements.roomEntryNotice.textContent = "방을 만들고 있습니다.";
  try {
    const room = await api.createRoom();
    elements.createdRoomCode.textContent = room.code;
    elements.createdRoom.hidden = false;
    elements.roomEntryNotice.textContent = "새 방 코드가 생성되었습니다.";
  } catch (error) {
    elements.roomEntryNotice.textContent = error.message;
  } finally {
    elements.createRoom.disabled = false;
  }
});

elements.copyRoomCode.addEventListener("click", async () => {
  const code = elements.createdRoomCode.textContent;
  try {
    await navigator.clipboard.writeText(code);
    elements.roomEntryNotice.textContent = "방 코드를 복사했습니다.";
  } catch {
    elements.roomEntryNotice.textContent = `방 코드: ${code}`;
  }
});

elements.enterCreatedRoom.addEventListener("click", () => {
  const code = elements.createdRoomCode.textContent;
  if (code) void enterRoom(code);
});

elements.joinRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const code = elements.roomCodeInput.value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    elements.roomEntryNotice.textContent = "방 코드는 영문과 숫자 6자리로 입력해 주세요.";
    elements.roomCodeInput.focus();
    return;
  }
  void enterRoom(code);
});

elements.roomCodeInput.addEventListener("input", () => {
  elements.roomCodeInput.value = elements.roomCodeInput.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
});

elements.startDemoRoom.addEventListener("click", async () => {
  const button = elements.startDemoRoom;
  if (button.disabled) return;
  button.disabled = true;
  elements.demoRoomNotice.textContent = "데모 방을 준비하고 있어요.";
  try {
    const room = await api.createDemoRoom();
    if (!activeRoomCode) await enterRoom(room.code, elements.demoRoomNotice);
  } catch {
    elements.demoRoomNotice.textContent = "데모 방을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
  } finally {
    button.disabled = false;
  }
});

elements.fridgeExpiryThreshold.addEventListener("change", async () => {
  const select = elements.fridgeExpiryThreshold;
  fridgeThresholdPending = true;
  select.disabled = true;
  try {
    await runApiAction(() => api.setFridgeExpiryThreshold(Number(select.value)));
  } finally {
    fridgeThresholdPending = false;
    select.value = String(expiryThresholdDays);
    select.disabled = !activeRoomCode;
  }
});

elements.fridgeEditCancel.addEventListener("click", () => elements.fridgeEditDialog.close());
elements.fridgeDeleteRequest.addEventListener("click", () => {
  elements.fridgeDeleteMessage.textContent =
    `‘${fridgeEditItem.initial.name}’을(를) 삭제할까요? 냉장고와 사람별 기록에서 모두 지워져요.`;
  elements.fridgeDeleteError.textContent = "";
  showFridgeDeleteConfirmation(true);
  elements.fridgeDeleteCancel.focus();
});

function cancelFridgeDeletion() {
  showFridgeDeleteConfirmation(false);
  elements.fridgeDeleteRequest.focus();
}

elements.fridgeDeleteCancel.addEventListener("click", cancelFridgeDeletion);
elements.fridgeDeleteConfirm.addEventListener("click", () => {
  void applyFridgeEdit(api.deleteFridgeItem, elements.fridgeDeleteError);
});
elements.fridgeEditDialog.addEventListener("cancel", (event) => {
  if (elements.fridgeEditSave.disabled) {
    event.preventDefault();
  } else if (!elements.fridgeDeletePanel.hidden) {
    event.preventDefault();
    cancelFridgeDeletion();
  }
});

elements.fridgeEditForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!fridgeEditItem || elements.fridgeEditSave.disabled) return;

  const edit = fridgeEditItem;
  const values = Object.fromEntries(new FormData(elements.fridgeEditForm));
  values.name = values.name.trim();
  const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== edit.initial[key]));
  if ("quantity" in changes) {
    const quantity = parseQuantity(changes.quantity);
    if (quantity === null) {
      elements.fridgeEditError.textContent = `수량은 1~${MAX_FRIDGE_QUANTITY} 사이의 정수로 입력해 주세요.`;
      elements.fridgeEditForm.elements.quantity.focus();
      return;
    }
    changes.quantity = quantity;
  }
  if (Object.keys(changes).length === 0) {
    elements.fridgeEditDialog.close();
    return;
  }
  void applyFridgeEdit((id) => api.updateFridgeItem(id, changes), elements.fridgeEditError);
});

elements.leaveRoom.addEventListener("click", () => {
  activeRoomCode = "";
  api.setRoomCode("");
  elements.receiptPayment.hidden = true;
  elements.fridgeExpiryThreshold.disabled = true;
  elements.fridgeEditDialog.close();
  fridgeEditItem = undefined;
  elements.menuSuggestionText.textContent = "";
  localStorage.removeItem("moasseum-active-room");
  window.location.hash = "";
  elements.createdRoom.hidden = true;
  elements.joinRoomForm.reset();
  elements.demoRoomNotice.textContent = "";
  showFeaturePage();
});

activeRoomCode =
  (localStorage.getItem("moasseum-active-room") || "")
    .trim()
    .toUpperCase();
api.setRoomCode(activeRoomCode);
bindMenuSuggestion({
  button: elements.menuSuggestionButton,
  result: elements.menuSuggestionText,
  getContext: () => `${activeRoomCode}:${expiryThresholdDays}`,
});

if (activeRoomCode) {
  void api.validateRoom(activeRoomCode)
    .then(() => refreshState())
    .catch((error) => showNotice(error.message));
}
window.addEventListener("hashchange", showFeaturePage);
showFeaturePage();