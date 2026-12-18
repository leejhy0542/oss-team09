import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateMonthlyCategoryTotals,
  calculateMonthlySpendingSummary,
  calculateMinimumTransfers,
  calculateShares,
  getExpiryInfo,
  filterExpenses,
} from "../Calcul.js";
import {
  calculateBalances,
  getExpiryStatus,
  isFridgeItemVisible,
  isValidDate,
  todayInSeoul,
} from "../server/rules.js";

test("월별 카테고리 합계: 한국 시간 기준으로 월을 나누고 잘못된 카테고리는 기타에 합산한다", () => {
  const totals = calculateMonthlyCategoryTotals([
    { createdAt: "2026-01-31T15:00:00Z", category: "장보기", amount: 1250 },
    { createdAt: "2026-01-31T14:00:00Z", category: "월세", amount: 3000 },
    { createdAt: "2026-02-10T00:00:00Z", category: "미분류", amount: 75 },
    { createdAt: "2026-02-11T00:00:00Z", category: "교통", amount: 500 },
    { createdAt: "잘못된 날짜", category: "기타", amount: 999 },
  ], ["공과금", "월세", "장보기", "기타", "교통"]);

  assert.deepEqual(totals, [
    {
      month: "2026-02",
      categories: [
        { category: "공과금", amount: 0n },
        { category: "월세", amount: 0n },
        { category: "장보기", amount: 1250n },
        { category: "기타", amount: 75n },
        { category: "교통", amount: 500n },
      ],
    },
    {
      month: "2026-01",
      categories: [
        { category: "공과금", amount: 0n },
        { category: "월세", amount: 3000n },
        { category: "장보기", amount: 0n },
        { category: "기타", amount: 0n },
        { category: "교통", amount: 0n },
      ],
    },
  ]);
});

test("월별 카테고리 합계: 내역이 없으면 빈 목록을 반환한다", () => {
  assert.deepEqual(calculateMonthlyCategoryTotals([]), []);
});

test("월별 지출 요약: 카테고리 합계와 전월 대비 증가·감소·변동 없음을 계산한다", () => {
  const summary = calculateMonthlySpendingSummary([
    { createdAt: "2026-09-15T00:00:00Z", category: "식비", amount: 2000 },
    { createdAt: "2026-06-15T00:00:00Z", category: "식비", amount: 1000 },
    { createdAt: "2026-07-15T00:00:00Z", category: "식비", amount: 2000 },
    { createdAt: "2026-07-16T00:00:00Z", category: "공과금", amount: 1000 },
    { createdAt: "2026-08-15T00:00:00Z", category: "식비", amount: 2000 },
  ]);

  assert.deepEqual(
    summary.map(({ month, total, changeFromPreviousMonth }) => [month, total, changeFromPreviousMonth]),
    [
      ["2026-09", 2000n, 0n],
      ["2026-08", 2000n, -1000n],
      ["2026-07", 3000n, 2000n],
      ["2026-06", 1000n, null],
    ],
  );
});

test("월별 지출 요약: 전월이 비어 있으면 그보다 오래된 달과 비교하지 않는다", () => {
  const [december] = calculateMonthlySpendingSummary([
    { createdAt: "2026-10-15T00:00:00Z", category: "식비", amount: 1000 },
    { createdAt: "2026-12-15T00:00:00Z", category: "식비", amount: 2000 },
  ]);
  assert.equal(december.month, "2026-12");
  assert.equal(december.changeFromPreviousMonth, null);
});

test("월별 지출 요약: 한국 시간 기준 1월과 전년도 12월을 비교한다", () => {
  const [january] = calculateMonthlySpendingSummary([
    { createdAt: "2026-12-31T14:59:59Z", category: "식비", amount: 1000 },
    { createdAt: "2026-12-31T15:00:00Z", category: "식비", amount: 2500 },
  ]);
  assert.equal(january.month, "2027-01");
  assert.equal(january.changeFromPreviousMonth, 1500n);
});

test("월별 지출 요약: 기존 기타 지출은 카테고리 설정에 기타가 없어도 합산한다", () => {
  const [summary] = calculateMonthlySpendingSummary([
    { createdAt: "2026-12-15T00:00:00Z", amount: 1500 },
  ], ["식비"]);
  assert.equal(summary.total, 1500n);
  assert.deepEqual(summary.categories, [
    { category: "식비", amount: 0n },
    { category: "기타", amount: 1500n },
  ]);
});

test("월별 지출 요약: 내역이 없으면 빈 목록을 반환한다", () => {
  assert.deepEqual(calculateMonthlySpendingSummary([]), []);
});

test("1인당 부담액: 나머지 원은 결제한 사람이 낸다", () => {
  assert.deepEqual(calculateShares(10000, ["민지", "서준", "하은"], "민지"), [
    { name: "민지", amount: 3334 },
    { name: "서준", amount: 3333 },
    { name: "하은", amount: 3333 },
  ]);
});

test("1인당 부담액: 균등 분배를 표시하기 위한 반올림 비율은 같은 금액으로 나눈다", () => {
  assert.deepEqual(
    calculateShares(30000, ["민지", "서준", "하은"], "민지", {
      민지: 33.34,
      서준: 33.33,
      하은: 33.33,
    }),
    [
      { name: "민지", amount: 10000 },
      { name: "서준", amount: 10000 },
      { name: "하은", amount: 10000 },
    ],
  );
});

test("1인당 부담액: 직접 입력한 비율로 나누고 반올림 합계는 원 단위로 맞춘다", () => {
  assert.deepEqual(
    calculateShares(9999, ["민지", "서준"], "민지", { 민지: 25, 서준: 75 }),
    [
      { name: "민지", amount: 2500 },
      { name: "서준", amount: 7499 },
    ],
  );
  assert.throws(
    () => calculateShares(1000, ["a", "b"], "a", { a: 60, b: 30 }),
    /100%/,
  );
  assert.throws(
    () => calculateShares(1000, ["a", "b"], "a", { a: 50, c: 50 }),
    /정산 비율/,
  );
});

test("1인당 부담액: 0원이나 소수 금액은 거부한다", () => {
  assert.throws(() => calculateShares(0, ["a", "b"], "a"), RangeError);
  assert.throws(() => calculateShares(100.5, ["a", "b"], "a"), RangeError);
});

test("최소 송금: 한 사람이 다 냈으면 나머지가 각자 한 번씩 보낸다", () => {
  assert.deepEqual(calculateMinimumTransfers({ 민지: 6666, 서준: -3333, 하은: -3333 }), [
    { from: "서준", to: "민지", amount: 3333 },
    { from: "하은", to: "민지", amount: 3333 },
  ]);
});

test("최소 송금: 금액이 맞는 쌍은 한 번에 정리해 송금 수를 줄인다", () => {
  const transfers = calculateMinimumTransfers({ a: 5000, b: -5000, c: 3000, d: -3000 });
  assert.equal(transfers.length, 2);
});

test("잔액 계산: 여러 지출을 누적하고 합계는 0이다", () => {
  const balances = calculateBalances({
    members: ["a", "b"],
    expenses: [
      { id: "1", amount: 10000, payer: "a", participants: ["a", "b"] },
      { id: "2", amount: 4000, payer: "b", participants: ["a", "b"] },
    ],
  });
  assert.deepEqual(balances, { a: 3000, b: -3000 });
});

test("잔액 계산: 지출별 사용자 비율을 반영한다", () => {
  const balances = calculateBalances({
    members: ["a", "b"],
    expenses: [{
      id: "1",
      amount: 10000,
      payer: "a",
      participants: ["a", "b"],
      splitPercentages: { a: 25, b: 75 },
    }],
  });
  assert.deepEqual(balances, { a: 7500, b: -7500 });
});

test("잔액 계산: 완료한 송금은 잔액에서 빠진다", () => {
  const balances = calculateBalances({
    members: ["a", "b"],
    expenses: [{ id: "1", amount: 10000, payer: "a", participants: ["a", "b"] }],
    completedTransfers: [{ from: "b", to: "a", amount: 5000 }],
  });
  assert.deepEqual(balances, { a: 0, b: 0 });
});

test("유통기한 판정: 지남, 임박(0~2일), 여유, 미입력", () => {
  const today = "2026-11-16";
  assert.equal(getExpiryStatus("2026-11-15", today).status, "expired");
  assert.equal(getExpiryStatus("2026-11-16", today).status, "soon");
  assert.equal(getExpiryStatus("2026-11-18", today).status, "soon");
  assert.equal(getExpiryStatus("2026-11-19", today).status, "fresh");
  assert.equal(getExpiryStatus("", today).status, "unknown");
});

test("유통기한 표시: 폐기 확인, 임박, 여유, 미입력을 구분한다", () => {
  const dateAfter = (days) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  };

  assert.equal(getExpiryInfo(dateAfter(-1)).label, "폐기 확인");
  assert.equal(getExpiryInfo(dateAfter(0)).label, "오늘까지");
  assert.equal(getExpiryInfo(dateAfter(2)).className, "expiry-soon");
  assert.equal(getExpiryInfo(dateAfter(3)).label, "여유");
  assert.equal(getExpiryInfo("").className, "expiry-unknown");
});

test("날짜 검사: 없는 날짜는 거부한다", () => {
  assert.equal(isValidDate("2026-02-29"), false);
  assert.equal(isValidDate("2028-02-29"), true);
  assert.equal(isValidDate("2026/11/16"), false);
});

test("오늘 날짜는 한국 시간 기준이다", () => {
  // UTC 11월 15일 16시 = 한국 11월 16일 새벽 1시
  assert.equal(todayInSeoul(new Date("2026-11-15T16:00:00Z")), "2026-11-16");
});

test("다 먹음·폐기 식품은 바꾼 지 7일이 지나면 목록에서 빠진다", () => {
  const now = new Date("2026-11-16T00:00:00Z");
  const item = (status, statusChangedAt) => ({ status, statusChangedAt });
  assert.equal(isFridgeItemVisible(item("available"), now), true);
  assert.equal(isFridgeItemVisible(item("consumed", "2026-11-10T00:00:00Z"), now), true);
  assert.equal(isFridgeItemVisible(item("discarded", "2026-11-09T00:00:00Z"), now), false);
});

test("지출 내역: 검색어와 카테고리를 함께 적용한다", () => {
  const expenses = [
    { title: "마트 장보기", category: "식비", amount: 2000 },
    { title: "마트 휴지", category: "생활용품", amount: 3000 },
    { title: "점심", category: "식비", amount: 5000 },
    { title: "Coffee", category: "식비", amount: 4000 },
    { title: "기록", amount: 1000 },
  ];

  assert.deepEqual(filterExpenses(expenses, " 마트 ", "식비"), [expenses[0]]);
  assert.deepEqual(filterExpenses(expenses, "coffee"), [expenses[3]]);
  assert.deepEqual(filterExpenses(expenses, "", "기타"), [expenses[4]]);
  assert.deepEqual(filterExpenses(expenses), expenses);
  assert.deepEqual(filterExpenses(expenses, "없는 항목"), []);
  assert.equal(expenses.length, 5);
});
