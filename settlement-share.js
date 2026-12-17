// 현재 정산의 대기 중인 송금을 단톡방에 붙여넣을 수 있는 텍스트로 만들고 복사합니다.
const wonFormatter = new Intl.NumberFormat("ko-KR");
const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  timeZone: "Asia/Seoul",
});

const COPIED_LABEL = "복사했어요";
const FAILURE_MESSAGE = "정산 내용을 복사하지 못했어요. 대기 중인 송금 목록을 직접 확인해 주세요.";

// 송금 목록을 "[모아씀 정산] 12월 17일 기준" 제목과 한 줄씩의 송금 안내로 바꿉니다.
// 대기 중인 송금이 없으면 빈 문자열을 돌려줍니다.
export function formatSettlementText(transfers, now = new Date()) {
  if (!Array.isArray(transfers) || transfers.length === 0) return "";
  const lines = transfers.map(
    ({ from, to, amount }) => `· ${from} → ${to} ${wonFormatter.format(amount)}원`,
  );
  return [`[모아씀 정산] ${dateFormatter.format(now)} 기준`, ...lines].join("\n");
}

// 복사 버튼에 동작을 연결합니다. 테스트에서는 writeText와 now를 가짜로 바꿀 수 있습니다.
export function bindSettlementCopy({
  button,
  getTransfers,
  onError = () => {},
  writeText = (text) => navigator.clipboard.writeText(text),
  now = () => new Date(),
  resetDelay = 2000,
} = {}) {
  if (!button || typeof getTransfers !== "function") {
    throw new TypeError("복사 버튼 또는 송금 목록 함수가 누락되었습니다.");
  }

  const originalLabel = button.textContent;
  let resetTimer;

  async function copySettlement() {
    const text = formatSettlementText(getTransfers(), now());
    if (!text) return;
    try {
      await writeText(text);
      button.textContent = COPIED_LABEL;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        button.textContent = originalLabel;
      }, resetDelay);
    } catch {
      onError(FAILURE_MESSAGE);
    }
  }

  button.addEventListener("click", copySettlement);
  return copySettlement;
}
