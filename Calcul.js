//유통기한 임박 계산 함수
export function getExpiryInfo(expirationDate) {
  if (!expirationDate) {
    return { label: "기한 미입력", className: "expiry-unknown", sortOrder: 3 };
  }

  const [year, month, day] = expirationDate.split("-").map(Number);
  const expiration = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const daysUntilExpiry = Math.round((expiration - today) / 86_400_000);

  if (daysUntilExpiry < 0) {
    return { label: "폐기 확인", className: "expiry-expired", sortOrder: 0 };
  }
  if (daysUntilExpiry <= 2) {
    return {
      label: daysUntilExpiry === 0 ? "오늘까지" : `${daysUntilExpiry}일 이내`,
      className: "expiry-soon",
      sortOrder: 1,
    };
  }
  return { label: "여유", className: "expiry-fresh", sortOrder: 2 };
}

//지출 내역 검색과 카테고리 필터
export function filterExpenses(expenses, keyword = "", category = "") {
  const search = keyword.trim().toLowerCase();

  return expenses.filter((expense) =>
    expense.title.toLowerCase().includes(search) &&
    (category === "" || (expense.category ?? "기타") === category),
  );
}

//월별 카테고리 소비 합계 함수
export const DEFAULT_EXPENSE_CATEGORIES = ["공과금", "월세", "식비", "생활용품", "기타"];
const monthFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "2-digit",
  timeZone: "Asia/Seoul",
});

export function calculateMonthlyCategoryTotals(
  expenses,
  categories = DEFAULT_EXPENSE_CATEGORIES,
) {
  const totalsByMonth = new Map();
  expenses.forEach((expense) => {
    const date = new Date(expense.createdAt);
    if (Number.isNaN(date.getTime())) {
      return;
    }

    const dateParts = Object.fromEntries(
      monthFormatter
        .formatToParts(date)
        .filter(({ type }) => type === "year" || type === "month")
        .map(({ type, value }) => [type, value]),
    );
    const monthKey = `${dateParts.year}-${dateParts.month}`;
    if (!totalsByMonth.has(monthKey)) {
      totalsByMonth.set(
        monthKey,
        new Map(categories.map((category) => [category, 0n])),
      );
    }

    const monthlyTotals = totalsByMonth.get(monthKey);
    const category = categories.includes(expense.category)
      ? expense.category
      : "기타";
    monthlyTotals.set(
      category,
      (monthlyTotals.get(category) ?? 0n) + BigInt(expense.amount),
    );
  });

  return [...totalsByMonth.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([month, monthlyTotals]) => ({
      month,
      categories: Array.from(monthlyTotals, ([category, amount]) => ({
        category,
        amount,
      })),
    }));
}

export function calculateMonthlySpendingSummary(expenses, categories) {
  const monthlySpending = calculateMonthlyCategoryTotals(expenses, categories).map((entry) => ({
    ...entry,
    total: entry.categories.reduce((sum, { amount }) => sum + amount, 0n),
  }));
  const totalsByMonth = new Map(monthlySpending.map(({ month, total }) => [month, total]));

  return monthlySpending.map((entry) => {
    const [year, month] = entry.month.split("-").map(Number);
    const previousMonth = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
    const previousTotal = totalsByMonth.get(previousMonth);
    return {
      ...entry,
      changeFromPreviousMonth: previousTotal === undefined ? null : entry.total - previousTotal,
    };
  });
}

//공동 비용 계산 규칙 함수
export function calculateShares(amount, participants, payer, percentages) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError("금액은 1원 이상의 안전한 정수여야 합니다.");
  }
  if (!Array.isArray(participants) || participants.length === 0) {
    throw new TypeError("부담할 사람을 한 명 이상 선택해야 합니다.");
  }
  if (
    participants.some(
      (name) =>
        typeof name !== "string" ||
        name.trim() === "" ||
        name !== name.trim(),
    ) ||
    new Set(participants).size !== participants.length
  ) {
    throw new TypeError("참여자 이름은 비어 있지 않고 서로 달라야 합니다.");
  }
  if (
    typeof payer !== "string" ||
    payer.trim() === "" ||
    payer !== payer.trim()
  ) {
    throw new TypeError("결제한 사람을 지정해야 합니다.");
  }

  if (percentages !== undefined) {
    if (
      percentages === null ||
      typeof percentages !== "object" ||
      Array.isArray(percentages)
    ) {
      throw new TypeError("정산 비율은 사람별 비율 객체여야 합니다.");
    }

    const percentageEntries = Object.entries(percentages);
    if (
      percentageEntries.length !== participants.length ||
      percentageEntries.some(([name, percentage]) =>
        !participants.includes(name) ||
        typeof percentage !== "number" ||
        !Number.isFinite(percentage) ||
        percentage < 0 ||
        percentage > 100 ||
        Math.abs(percentage * 100 - Math.round(percentage * 100)) > 1e-8
      )
    ) {
      throw new TypeError("참여자별 정산 비율은 0~100 사이의 소수점 둘째 자리까지 입력해 주세요.");
    }

    const totalBasisPoints = percentageEntries.reduce(
      (total, [, percentage]) => total + Math.round(percentage * 100),
      0,
    );
    if (totalBasisPoints !== 10000) {
      throw new RangeError("정산 비율의 합계는 100%여야 합니다.");
    }

    const evenShareBasisPoints = Math.floor(10000 / participants.length);
    const evenShareRemainder = 10000 % participants.length;
    const basisPoints = participants.map((name) =>
      Math.round(percentages[name] * 100),
    );
    const isRoundedEvenSplit =
      basisPoints.filter((value) => value === evenShareBasisPoints + 1).length ===
        evenShareRemainder &&
      basisPoints.every(
        (value) =>
          value === evenShareBasisPoints ||
          value === evenShareBasisPoints + 1,
      );

    if (!isRoundedEvenSplit) {
      const shares = participants.map((name, index) => {
        const weightedAmount = BigInt(amount) * BigInt(basisPoints[index]);
        return {
          name,
          amount: Number(weightedAmount / 10000n),
          remainder: weightedAmount % 10000n,
          index,
        };
      });
      const remaining =
        amount - shares.reduce((total, share) => total + share.amount, 0);
      const remainderOrder = [...shares].sort((left, right) => {
        if (left.remainder > right.remainder) return -1;
        if (left.remainder < right.remainder) return 1;
        return left.index - right.index;
      });
      for (let index = 0; index < remaining; index += 1) {
        remainderOrder[index].amount += 1;
      }
      return shares.map(({ name, amount: share }) => ({ name, amount: share }));
    }
  }

  const baseShare = Math.floor(amount / participants.length);
  const remainder = amount % participants.length;
  const shares = new Map(participants.map((name) => [name, baseShare]));
  shares.set(payer, (shares.get(payer) ?? 0) + remainder);

  return Array.from(shares, ([name, share]) => ({ name, amount: share }));
}

//1인당 최소 송금액 계산 규칙 함수
export function calculateMinimumTransfers(balances) {
  if (!balances || typeof balances !== "object" || Array.isArray(balances)) {
    throw new TypeError("정산 잔액은 사람별 금액 객체여야 합니다.");
  }

  const entries = Object.entries(balances);
  if (
    entries.some(
      ([name, amount]) =>
        name.trim() === "" ||
        name !== name.trim() ||
        !Number.isSafeInteger(amount),
    )
  ) {
    throw new TypeError("정산 잔액은 이름과 안전한 정수 금액이어야 합니다.");
  }
  const balanceTotal = entries.reduce((total, [, amount]) => {
    const nextTotal = total + amount;
    if (!Number.isSafeInteger(nextTotal)) {
      throw new RangeError("정산 잔액 합계가 안전한 계산 범위를 초과했습니다.");
    }
    return nextTotal;
  }, 0);
  if (balanceTotal !== 0) {
    throw new RangeError("정산 잔액의 합계가 0이 아닙니다.");
  }

  const names = entries.map(([name]) => name);
  const remaining = entries.map(([, amount]) => amount);
  const transfers = [];
  let bestTransfers = null;

  function search() {
    const first = remaining.findIndex((amount) => amount !== 0);
    if (first === -1) {
      if (bestTransfers === null || transfers.length < bestTransfers.length) {
        bestTransfers = transfers.map((transfer) => ({ ...transfer }));
      }
      return;
    }
    if (bestTransfers !== null && transfers.length >= bestTransfers.length) {
      return;
    }

    const triedBalances = new Set();
    for (let index = first + 1; index < remaining.length; index += 1) {
      if (remaining[index] === 0) {
        continue;
      }
      if (
        (remaining[first] < 0 && remaining[index] < 0) ||
        (remaining[first] > 0 && remaining[index] > 0)
      ) {
        continue;
      }
      if (triedBalances.has(remaining[index])) {
        continue;
      }
      triedBalances.add(remaining[index]);

      const firstBalance = remaining[first];
      const otherBalance = remaining[index];
      const amount = Math.min(
        Math.abs(firstBalance),
        Math.abs(otherBalance),
      );
      if (remaining[first] < 0) {
        remaining[first] += amount;
        remaining[index] -= amount;
        transfers.push({
          from: names[first],
          to: names[index],
          amount,
        });
      } else {
        remaining[first] -= amount;
        remaining[index] += amount;
        transfers.push({
          from: names[index],
          to: names[first],
          amount,
        });
      }

      search();

      transfers.pop();
      remaining[first] = firstBalance;
      remaining[index] = otherBalance;
    }
  }

  search();
  return bestTransfers ?? [];
}
