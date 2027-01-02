import type { AirportOption } from "@qlvmb/shared-types";

import { requestApi } from "@/lib/api-client";

function laChuoi(giaTri: unknown): giaTri is string {
  return typeof giaTri === "string";
}

function laSanBayHopLe(giaTri: unknown): giaTri is AirportOption {
  if (!giaTri || typeof giaTri !== "object") {
    return false;
  }

  const banGhi = giaTri as Record<string, unknown>;

  return (
    laChuoi(banGhi.code) &&
    laChuoi(banGhi.cityName) &&
    laChuoi(banGhi.airportName) &&
    laChuoi(banGhi.terminalLabel)
  );
}

export async function fetchAirportOptions(
  query: string,
  signal?: AbortSignal
): Promise<AirportOption[]> {
  const tuKhoa = query.trim();

  const params = new URLSearchParams({ query: tuKhoa });
  const payload = await requestApi<unknown[]>(
    `/api/airports?${params.toString()}`,
    {
      fallbackMessage: "Không tải được dữ liệu sân bay.",
      method: "GET",
      showErrorToast: false,
      signal
    }
  );

  if (!Array.isArray(payload)) {
    return [];
  }

  return payload.filter(laSanBayHopLe);
}

function chuanHoaTenSanBay(giaTri: string): string {
  return giaTri.trim().normalize("NFC").toUpperCase();
}

// API tìm chuyến chỉ nhận mã sân bay, nên đổi tên thành phố thành mã trước khi gửi.
// Không xác định được duy nhất một sân bay thì giữ nguyên để trang kết quả báo lỗi.
export async function chuyenThanhMaSanBay(giaTri: string): Promise<string> {
  const tuKhoa = chuanHoaTenSanBay(giaTri);

  if (!tuKhoa || /^[A-Z]{3}$/.test(tuKhoa)) {
    return tuKhoa;
  }

  try {
    const danhSach = await fetchAirportOptions(tuKhoa);
    const khopHoanToan = danhSach.filter((sanBay) =>
      [sanBay.cityName, sanBay.airportName].some((ten) => chuanHoaTenSanBay(ten) === tuKhoa)
    );
    const ungVien = khopHoanToan.length > 0 ? khopHoanToan : danhSach;

    return ungVien.length === 1 ? ungVien[0].code : tuKhoa;
  } catch {
    return tuKhoa;
  }
}
