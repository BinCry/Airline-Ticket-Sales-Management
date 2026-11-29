import type { ApiPaymentSessionResponse } from "@qlvmb/shared-types";

// Quyền mà API /api/payments/callback yêu cầu (SecurityConfig phía backend).
export const QUYEN_XAC_NHAN_THANH_TOAN_THU_CONG = "backoffice.sales";

export function laPhienThanhToanLocalDangCho(session: ApiPaymentSessionResponse | null): boolean {
  return Boolean(session) && session!.sessionMode === "local" && session!.paymentStatus === "pending";
}

export function laPhienThanhToanDangCho(session: ApiPaymentSessionResponse | null): boolean {
  return Boolean(session) && session!.paymentStatus === "pending";
}

// Chỉ nhân viên có quyền bán vé (backoffice.sales) mới được xác nhận thanh toán thủ công.
// Thay thế: trước đây còn bắt buộc phiên "local", nên trên môi trường thật (SePay live/QR) nhân viên CSKH
// không thấy nút "Tôi đã hoàn tất thanh toán" (C-03.01). API /api/payments/callback không phân biệt chế độ phiên,
// nên nay nhân viên xác nhận được cả phiên live khi khách đã chuyển khoản/thanh toán tại quầy.
export function coTheXacNhanThanhToanThuCong(
  session: ApiPaymentSessionResponse | null,
  permissions: readonly string[] = []
): boolean {
  return laPhienThanhToanDangCho(session) && permissions.includes(QUYEN_XAC_NHAN_THANH_TOAN_THU_CONG);
}
