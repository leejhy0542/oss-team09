export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
export const RECEIPT_IMAGE_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
];
export const RECEIPT_FORMAT_MESSAGE = "영수증 사진은 JPEG, PNG, WebP, HEIC 또는 HEIF 형식이어야 합니다.";

// HEIC·HEIF 파일의 ftyp 영역에서 형식 식별자 확인
function hasHeifSignature(data) {
  if (data.length < 16 || data.toString("ascii", 4, 8) !== "ftyp") return false;
  const boxSize = data.readUInt32BE(0);
  if (boxSize < 16 || boxSize > data.length || boxSize % 4 !== 0) return false;

  const majorBrand = data.toString("ascii", 8, 12);
  if (majorBrand === "avif" || majorBrand === "avis") return false;
  const brands = [majorBrand];
  for (let offset = 16; offset < boxSize; offset += 4) {
    brands.push(data.toString("ascii", offset, offset + 4));
  }
  return brands.some((brand) => [
    "mif1", "msf1", "heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs",
  ].includes(brand));
}

// 파일 앞부분의 형식 표시 확인. 이미지 전체 해독은 Gemini에서 처리
function hasImageSignature(data, mimeType) {
  if (mimeType === "image/jpeg") {
    return data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  }
  if (mimeType === "image/png") {
    return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === "image/webp") {
    return data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  }
  return hasHeifSignature(data);
}

// 업로드 크기와 파일 형식을 검사
export function validateReceiptImage(data, mimeType) {
  if (!RECEIPT_IMAGE_TYPES.includes(mimeType)) {
    throw new TypeError(RECEIPT_FORMAT_MESSAGE);
  }
  if (!Buffer.isBuffer(data) || data.length === 0) {
    throw new TypeError("영수증 사진을 읽을 수 없거나 비어 있습니다. 사진을 다시 업로드해 주세요.");
  }
  if (data.length > MAX_RECEIPT_BYTES) {
    throw new RangeError("영수증 이미지는 5MB 이하여야 합니다.");
  }

  if (!hasImageSignature(data, mimeType)) {
    throw new TypeError("영수증 사진의 파일 형식이 손상되었거나 올바르지 않습니다. 사진을 다시 업로드해 주세요.");
  }
}

// 금액이 원 단위 정수나 null이 아닌 경우 예외를 발생
function validateAmount(value, allowNegative = false) {
  if (value !== null && (!Number.isSafeInteger(value) || (!allowNegative && value < 0))) {
    throw new TypeError("금액은 원 단위 정수 또는 null이어야 합니다.");
  }
  return value;
}

function validateName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("품목이나 할인 이름이 비어 있습니다.");
  }
  return value.trim();
}

// 읽지 못한 영수증 금액은 null로 처리하고, 합계가 안전한 정수 범위를 벗어나면 예외를 발생
function sumAmounts(amounts) {
  if (amounts.includes(null)) return null;
  const total = Number(amounts.reduce((sum, amount) => sum + BigInt(amount), 0n));
  if (!Number.isSafeInteger(total)) {
    throw new RangeError("합계가 안전한 정수 범위를 벗어났습니다.");
  }
  return total;
}

// 추출값을 검사하고 품목 이름의 앞쪽 기호를 제거하며, 금액 합계와 최종 결제 금액의 일치 여부를 계산
export function normalizeReceiptResult(value) {
  if (!value || !Array.isArray(value.items) || !Array.isArray(value.adjustments)) {
    throw new TypeError("영수증 추출 결과의 형식이 올바르지 않습니다.");
  }

  const items = value.items.map((item) => {
    if (!item || typeof item !== "object") throw new TypeError("품목 정보가 올바르지 않습니다.");
    const name = validateName(validateName(item.name).replace(/^[*＊\s]+/u, ""));
    if (item.quantity !== null && (!Number.isFinite(item.quantity) || item.quantity <= 0)) {
      throw new TypeError("수량은 양수 또는 null이어야 합니다.");
    }
    return {
      name,
      quantity: item.quantity,
      unitPrice: validateAmount(item.unitPrice),
      lineAmount: validateAmount(item.lineAmount),
    };
  });
  const adjustments = value.adjustments.map((adjustment) => {
    if (!adjustment || typeof adjustment !== "object") {
      throw new TypeError("할인 정보가 올바르지 않습니다.");
    }
    return {
      name: validateName(adjustment.name),
      amount: validateAmount(adjustment.amount, true),
    };
  });
  const totalAmount = validateAmount(value.totalAmount);
  const itemsTotal = sumAmounts(items.map((item) => item.lineAmount));
  const adjustmentsTotal = sumAmounts(adjustments.map((adjustment) => adjustment.amount));
  const calculatedTotal = sumAmounts([itemsTotal, adjustmentsTotal]);
  const difference = calculatedTotal === null || totalAmount === null
    ? null
    : sumAmounts([totalAmount, -calculatedTotal]);

  return {
    items,
    adjustments,
    totalAmount,
    validation: {
      itemsTotal,
      adjustmentsTotal,
      calculatedTotal,
      difference,
      totalsMatch: difference === null ? null : difference === 0,
    },
  };
}
