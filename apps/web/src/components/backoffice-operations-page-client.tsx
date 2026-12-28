"use client";

import { useEffect, useRef, useState } from "react";

import type { AirportOption } from "@qlvmb/shared-types";

import { VoucherConditionEditor } from "@/components/voucher-condition-editor";
import { VoucherConditionSummary } from "@/components/voucher-condition-summary";
import { VoucherStatisticsPanel } from "@/components/voucher-statistics-panel";
import { VoucherOriginSummary, useVoucherPresentationTime } from "@/components/voucher-origin-summary";
import { canEditVoucherMetadata, canEditVoucherPolicy, getEffectiveVoucherStatus, getVoucherSource, voucherExpiryMillis } from "@/lib/voucher-presentation";
import { buildVoucherConditions, createVoucherConditionDraft, type VoucherConditionDraft } from "@/lib/voucher-conditions";
import { DateField } from "@/components/date-field";
import { OperationsAircraftPanel } from "@/components/operations-aircraft-panel";
import {BackofficeBaggagePanel} from "@/components/backoffice-baggage-panel";
import { DateTimeField } from "@/components/date-time-field";
import { SectionHeading } from "@/components/section-heading";
import { StatusChip } from "@/components/status-chip";
import { resolveApiClientErrorMessage } from "@/lib/api-client";
import { fetchAirportOptions } from "@/lib/airport-api";
import { loadActiveAuthSession } from "@/lib/auth-session";
import {
  buildBackofficeVoucherUpdatePayload,
  cancelBackofficeOperationsFlight,
  createBackofficeOperationsFlight,
  createBackofficeOperationsVoucher,
  fetchBackofficeOperationsFlights,
  fetchBackofficeOperationsVouchers,
  hideBackofficeOperationsVoucher,
  hideCancelledBackofficeOperationsFlight,
  revokeBackofficeOperationsVoucher,
  type BackofficeFareReadonlyItem,
  type BackofficeOperationsFlightCreateInput,
  type BackofficeOperationsFlightItem,
  type BackofficeOperationsUpdateInput,
  type BackofficeVoucherCreateInput,
  type BackofficeVoucherItem,
  type BackofficeVoucherUpdateInput,
  updateBackofficeOperationsFlight,
  updateBackofficeOperationsVoucher
} from "@/lib/backoffice-operations-api";
import { layLopMauGoiGia } from "@/lib/display";
import { formatDateTime as formatDateTimeText } from "@/lib/format";
import { pushToast } from "@/lib/toast";
import { fetchAircraft, fetchAircraftTypes, type AircraftItem, type AircraftTypeItem } from "@/lib/seat-map-api";

type OperationsState = "idle" | "loading" | "success" | "error";

const OPERATIONS_NAV_ITEMS = [
  { id: "operations-create-flight", label: "Tạo chuyến bay" },
  { id: "operations-flight-lookup", label: "Tra cứu vận hành" },
  { id: "operations-aircraft", label: "Tàu bay và sơ đồ ghế" },
  { id: "operations-baggage", label: "Hành lý ký gửi" },
  { id: "operations-create-voucher", label: "Tạo voucher mới" },
  { id: "operations-voucher-lookup", label: "Tra cứu voucher" },
  { id: "operations-voucher-statistics", label: "Thống kê voucher" }
] as const;

type OperationsNavId = (typeof OPERATIONS_NAV_ITEMS)[number]["id"];

const STATUS_OPTIONS = [
  { value: "scheduled", label: "Theo lịch" },
  { value: "on_time", label: "Đúng giờ" },
  { value: "boarding", label: "Đang lên máy bay" },
  { value: "delayed", label: "Trễ" },
  { value: "departed", label: "Đã khởi hành" },
  { value: "landed", label: "Đã hạ cánh" },
  { value: "cancelled", label: "Đã hủy" }
] as const;

const FLIGHT_UPDATE_STATUS_OPTIONS = STATUS_OPTIONS.filter((option) => option.value !== "cancelled");

const toneMap = {
  scheduled: "neutral",
  on_time: "success",
  boarding: "info",
  delayed: "warning",
  departed: "neutral",
  landed: "success",
  cancelled: "danger"
} as const;

const VOUCHER_STATUS_OPTIONS = [
  { value: "ALL", label: "Tất cả" },
  { value: "AVAILABLE", label: "Khả dụng" },
  { value: "RESERVED", label: "Đang giữ chỗ" },
  { value: "USED", label: "Đã sử dụng" },
  { value: "EXPIRED", label: "Hết hạn" },
  { value: "REVOKED", label: "Đã thu hồi" }
] as const;

const VOUCHER_EDITABLE_STATUS_OPTIONS = [
  { value: "AVAILABLE", label: "Khả dụng" },
  { value: "EXPIRED", label: "Hết hạn" },
  { value: "REVOKED", label: "Đã thu hồi" }
] as const;

const HANG_VE_CO_DINH = [
  { fareFamily: "pho_thong_tiet_kiem", title: "Phổ thông tiết kiệm", priceOffset: 0 },
  { fareFamily: "pho_thong_linh_hoat", title: "Phổ thông linh hoạt", priceOffset: 5000 },
  { fareFamily: "thuong_gia", title: "Thương gia", priceOffset: 10000 }
] as const;

function formatDateTime(value: string) {
  return formatDateTimeText(value);
}

function formatCurrency(value: number, currency = "VND") {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value);
}

function formatVoucherStatus(status: string) {
  switch (status) {
    case "UNVERIFIED":
      return "Chưa xác minh hạn dùng";
    case "AVAILABLE":
      return "Khả dụng";
    case "RESERVED":
      return "Đang giữ chỗ";
    case "USED":
      return "Đã sử dụng";
    case "EXPIRED":
      return "Hết hạn";
    case "REVOKED":
      return "Đã thu hồi";
    default:
      return status;
  }
}

function resolveVoucherTone(status: string) {
  switch (status) {
    case "AVAILABLE":
      return "success";
    case "RESERVED":
      return "warning";
    case "USED":
      return "neutral";
    case "EXPIRED":
      return "danger";
    case "REVOKED":
      return "neutral";
    default:
      return "info";
  }
}

function toDateTimeLocalValue(value: string) {
  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }
  const timezoneOffset = parsedDate.getTimezoneOffset() * 60_000;
  return new Date(parsedDate.getTime() - timezoneOffset).toISOString().slice(0, 16);
}

function toApiDateTimeValue(value: string) {
  const parsedDate = new Date(value);
  return Number.isNaN(parsedDate.getTime()) ? value : parsedDate.toISOString();
}

function createDefaultVoucherExpiryValue() {
  const currentDate = new Date();
  currentDate.setDate(currentDate.getDate() + 14);
  currentDate.setHours(10, 0, 0, 0);
  return toDateTimeLocalValue(currentDate.toISOString());
}

function createDefaultFlightDepartureValue() {
  const currentDate = new Date();
  currentDate.setDate(currentDate.getDate() + 1);
  currentDate.setHours(8, 30, 0, 0);
  return toDateTimeLocalValue(currentDate.toISOString());
}

function createDefaultFlightArrivalValue() {
  const currentDate = new Date();
  currentDate.setDate(currentDate.getDate() + 1);
  currentDate.setHours(10, 30, 0, 0);
  return toDateTimeLocalValue(currentDate.toISOString());
}

function createEmptyFlightForm(): BackofficeOperationsFlightCreateInput {
  return {
    code: "",
    originCode: "",
    destinationCode: "",
    departureAt: createDefaultFlightDepartureValue(),
    arrivalAt: createDefaultFlightArrivalValue(),
    gate: "",
    note: "",
    salesOpen: true,
    baseFare: 1200000,
    aircraftId: null
  };
}

function createEmptyVoucherForm(): BackofficeVoucherCreateInput {
  return {
    memberEmail: "",
    voucherCode: "",
    title: "",
    description: "",
    discountAmount: 100000,
    currency: "VND",
    expiresAt: createDefaultVoucherExpiryValue()
  };
}

function buildFlightDraft(flight: BackofficeOperationsFlightItem): BackofficeOperationsUpdateInput {
  return {
    status: flight.status,
    departureAt:toDateTimeLocalValue(flight.departureAt),
    arrivalAt:toDateTimeLocalValue(flight.arrivalAt),
    gate: flight.gate,
    note: flight.note,
    salesOpen: flight.salesOpen,
    baseFare: flight.baseFare,
    aircraftId: flight.aircraftId ?? null
  };
}

function taoDanhSachHangVeCoDinh(baseFare: number, aircraftType: AircraftTypeItem | undefined): BackofficeFareReadonlyItem[] {
  return HANG_VE_CO_DINH.map((fare) => {
    const rows = aircraftType?.seatLayout.rows.filter((row) => row.fareFamily === fare.fareFamily) ?? [];
    return {
    fareFamily: fare.fareFamily,
    title: fare.title,
    totalSeats: rows.reduce((total, row) => total + row.seats.filter((column) => !aircraftType?.seatLayout.disabledSeats.includes(`${row.row}${column}`)).length, 0),
    rowStart: rows.length ? Math.min(...rows.map((row) => row.row)) : 0,
    rowEnd: rows.length ? Math.max(...rows.map((row) => row.row)) : 0,
    price: baseFare + fare.priceOffset
  }; });
}

// Thay thế: trước đây ô trống bị ép về giá cũ nên không xóa hết được chữ số;
// nay ô trống trả về 0 (hiển thị rỗng) để người dùng xóa và gõ lại tự nhiên, kiểm tra > 0 khi lưu.
export function capNhatSoTienHopLe(value: string): number {
  const phanSo = value.replace(/\D/g, "");
  if (!phanSo) {
    return 0;
  }

  const giaDaNhap = Number(phanSo);
  return Number.isFinite(giaDaNhap) ? Math.round(giaDaNhap) : 0;
}

// Ô tiền hiển thị rỗng khi giá trị là 0 để không bị dính số 0 ở đầu.
export function hienThiOSoTien(value: number | null | undefined): string {
  return value && value > 0 ? String(value) : "";
}

const THONG_BAO_GIA_KHONG_HOP_LE = "Vui lòng nhập giá gốc Phổ thông tiết kiệm lớn hơn 0.";
const THONG_BAO_GIAM_GIA_KHONG_HOP_LE = "Vui lòng nhập số tiền giảm của voucher lớn hơn 0.";

export function buildVoucherDraft(voucher: BackofficeVoucherItem): BackofficeVoucherUpdateInput {
  return {
    title: voucher.title,
    description: voucher.description,
    discountAmount: voucher.discountAmount,
    currency: voucher.currency,
    status: voucher.status,
    expiresAt: toDateTimeLocalValue(voucher.expiresAt)
  };
}

export function BackofficeOperationsPageClient() {
  const [code, setCode] = useState("");
  const [date, setDate] = useState("");
  const [state, setState] = useState<OperationsState>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [aircraft, setAircraft] = useState<AircraftItem[]>([]);
  const [aircraftTypes, setAircraftTypes] = useState<AircraftTypeItem[]>([]);
  const [aircraftError, setAircraftError] = useState<string | null>(null);
  const [flights, setFlights] = useState<BackofficeOperationsFlightItem[]>([]);
  const [drafts, setDrafts] = useState<Record<number, BackofficeOperationsUpdateInput>>({});
  const [pendingFlightAction, setPendingFlightAction] = useState<string | null>(null);
  // Danh sách chuyến bay đang mở chi tiết (collapsible)
  const [expandedFlightIds, setExpandedFlightIds] = useState<Set<number>>(new Set());
  const [flightForm, setFlightForm] = useState<BackofficeOperationsFlightCreateInput>(createEmptyFlightForm);
  const [goiYSanBayDi, setGoiYSanBayDi] = useState<AirportOption[]>([]);
  const [goiYSanBayDen, setGoiYSanBayDen] = useState<AirportOption[]>([]);
  const [dangTaiSanBayDi, setDangTaiSanBayDi] = useState(false);
  const [dangTaiSanBayDen, setDangTaiSanBayDen] = useState(false);

  const [voucherState, setVoucherState] = useState<OperationsState>("loading");
  const [voucherErrorMessage, setVoucherErrorMessage] = useState<string | null>(null);
  const [voucherEmail, setVoucherEmail] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherStatus, setVoucherStatus] = useState("ALL");
  const [vouchers, setVouchers] = useState<BackofficeVoucherItem[]>([]);
  const voucherPresentationTime = useVoucherPresentationTime(vouchers);
  const [conditionForm, setConditionForm] = useState(createVoucherConditionDraft);
  const [conditionDrafts, setConditionDrafts] = useState<Record<number, { value: VoucherConditionDraft; changed: boolean }>>({});
  const [voucherForm, setVoucherForm] = useState<BackofficeVoucherCreateInput>(createEmptyVoucherForm);
  const [voucherDrafts, setVoucherDrafts] = useState<Record<number, BackofficeVoucherUpdateInput>>({});
  const [pendingVoucherAction, setPendingVoucherAction] = useState<string | null>(null);
  const operationsRootRef = useRef<HTMLElement>(null);
  const operationsNavRef = useRef<HTMLElement>(null);
  const [activeOperationsSection, setActiveOperationsSection] = useState<OperationsNavId>(
    "operations-create-flight"
  );

  useEffect(() => {
    setAccessToken(loadActiveAuthSession()?.accessToken ?? null);
  }, []);

  useEffect(() => {
    if (!accessToken) {
      return;
    }
    void loadFlightStatus("", "", accessToken);
    void loadVouchers("", "", "ALL", accessToken);
    void loadAircraftCatalog(accessToken);
  }, [accessToken]);

  async function loadAircraftCatalog(token: string) {
    setAircraftError(null);
    try {
      const [types, items] = await Promise.all([fetchAircraftTypes(token), fetchAircraft(token)]);
      setAircraftTypes(types); setAircraft(items);
    } catch (error) {
      setAircraftTypes([]); setAircraft([]);
      setAircraftError(resolveApiClientErrorMessage(error, "Không thể tải danh mục tàu bay."));
    }
  }

  useEffect(() => {
    const nav = operationsNavRef.current;
    const root = operationsRootRef.current;
    if (!nav || !root) {
      return;
    }

    const sections = OPERATIONS_NAV_ITEMS.map((item) => root.querySelector<HTMLElement>(`#${item.id}`))
      .filter((section): section is HTMLElement => section !== null);
    const previousMargins = sections.map((section) => section.style.scrollMarginTop);

    let frame = 0;
    let clearance = 0;
    const updateActiveSection = () => {
      frame = 0;
      const positions = sections.map((section) => ({ section, top: section.getBoundingClientRect().top }));
      const passed = positions.filter(({ top }) => top <= clearance + 2);
      const nearest = passed[passed.length - 1] ?? positions[0];
      if (!nearest) {
        return;
      }
      // Giữ lựa chọn khi hai mục cùng hàng; các mục khác theo vị trí cuộn thực.
      const peers = positions.filter(({ top }) => Math.abs(top - nearest.top) <= 2);
      setActiveOperationsSection((current) => peers.some(({ section }) => section.id === current)
        ? current
        : nearest.section.id as OperationsNavId);
    };
    const scheduleActiveSection = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(updateActiveSection);
      }
    };

    const updateClearance = () => {
      // Thay khoảng bù cố định bằng chiều cao thực của menu Operations.
      const stickyTop = Number.parseFloat(window.getComputedStyle(nav).top) || 0;
      clearance = Math.ceil(stickyTop + nav.getBoundingClientRect().height + 16);
      const margin = `${clearance}px`;
      sections.forEach((section) => { section.style.scrollMarginTop = margin; });
      scheduleActiveSection();
    };

    updateClearance();
    const observer = new ResizeObserver(updateClearance);
    observer.observe(nav);
    window.addEventListener("resize", updateClearance);
    window.addEventListener("scroll", scheduleActiveSection, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateClearance);
      window.removeEventListener("scroll", scheduleActiveSection);
      window.cancelAnimationFrame(frame);
      sections.forEach((section, index) => { section.style.scrollMarginTop = previousMargins[index]; });
    };
  }, []);

  function handleOperationsSectionNavigation(event: React.MouseEvent<HTMLAnchorElement>, sectionId: OperationsNavId) {
    event.preventDefault();
    setActiveOperationsSection(sectionId);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", `#${sectionId}`);
  }

  useEffect(() => {
    const tuKhoa = flightForm.originCode.trim();

    if (!tuKhoa) {
      setGoiYSanBayDi([]);
      setDangTaiSanBayDi(false);
      return;
    }

    const boDieuKhien = new AbortController();
    const boDem = setTimeout(async () => {
      setDangTaiSanBayDi(true);

      try {
        const danhSach = await fetchAirportOptions(tuKhoa, boDieuKhien.signal);
        setGoiYSanBayDi(danhSach);
      } catch {
        if (!boDieuKhien.signal.aborted) {
          setGoiYSanBayDi([]);
        }
      } finally {
        if (!boDieuKhien.signal.aborted) {
          setDangTaiSanBayDi(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(boDem);
      boDieuKhien.abort();
    };
  }, [flightForm.originCode]);

  useEffect(() => {
    const tuKhoa = flightForm.destinationCode.trim();

    if (!tuKhoa) {
      setGoiYSanBayDen([]);
      setDangTaiSanBayDen(false);
      return;
    }

    const boDieuKhien = new AbortController();
    const boDem = setTimeout(async () => {
      setDangTaiSanBayDen(true);

      try {
        const danhSach = await fetchAirportOptions(tuKhoa, boDieuKhien.signal);
        setGoiYSanBayDen(danhSach);
      } catch {
        if (!boDieuKhien.signal.aborted) {
          setGoiYSanBayDen([]);
        }
      } finally {
        if (!boDieuKhien.signal.aborted) {
          setDangTaiSanBayDen(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(boDem);
      boDieuKhien.abort();
    };
  }, [flightForm.destinationCode]);

  async function loadFlightStatus(nextDate: string, nextCode: string, nextAccessToken: string) {
    setState("loading");
    setErrorMessage(null);

    try {
      const nextFlightStatus = await fetchBackofficeOperationsFlights(nextAccessToken, {
        code: nextCode,
        date: nextDate
      });
      setFlights(nextFlightStatus.flights);
      setDrafts(
        Object.fromEntries(nextFlightStatus.flights.map((flight) => [flight.flightId, buildFlightDraft(flight)]))
      );
      setState("success");
    } catch (error) {
      setFlights([]);
      setDrafts({});
      setErrorMessage(resolveApiClientErrorMessage(error, "Không thể tải dữ liệu chuyến bay lúc này."));
      setState("error");
    }
  }

  async function loadVouchers(
    nextEmail: string,
    nextCode: string,
    nextStatus: string,
    nextAccessToken: string
  ) {
    setVoucherState("loading");
    setVoucherErrorMessage(null);

    try {
      const payload = await fetchBackofficeOperationsVouchers(nextAccessToken, {
        email: nextEmail,
        code: nextCode,
        status: nextStatus === "ALL" ? null : nextStatus
      });
      setVouchers(payload.vouchers);
      setConditionDrafts(Object.fromEntries(payload.vouchers.map((voucher) => [voucher.voucherId, {
        value: createVoucherConditionDraft(voucher.conditions), changed: false
      }])));
      setVoucherDrafts(
        Object.fromEntries(payload.vouchers.map((voucher) => [voucher.voucherId, buildVoucherDraft(voucher)]))
      );
      setVoucherState("success");
    } catch (error) {
      setVouchers([]);
      setVoucherDrafts({});
      setVoucherErrorMessage(resolveApiClientErrorMessage(error, "Không thể tải danh sách voucher vận hành lúc này."));
      setVoucherState("error");
    }
  }

  function updateFlightFormField<TKey extends keyof BackofficeOperationsFlightCreateInput>(
    key: TKey,
    value: BackofficeOperationsFlightCreateInput[TKey]
  ) {
    setFlightForm((current) => ({
      ...current,
      [key]: value
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || pendingFlightAction !== null) {
      return;
    }
    await loadFlightStatus(date, code.trim().toUpperCase(), accessToken);
  }

  async function handleCreateFlight() {
    if (!accessToken || pendingFlightAction !== null) {
      return;
    }

    if (!(flightForm.baseFare > 0)) {
      setErrorMessage(THONG_BAO_GIA_KHONG_HOP_LE);
      return;
    }

    setPendingFlightAction("create-flight");
    setErrorMessage(null);
    try {
      await createBackofficeOperationsFlight(
        {
          ...flightForm,
          code: flightForm.code.trim().toUpperCase(),
          originCode: flightForm.originCode.trim().toUpperCase(),
          destinationCode: flightForm.destinationCode.trim().toUpperCase(),
          gate: flightForm.gate.trim().toUpperCase(),
          note: flightForm.note.trim(),
          departureAt: toApiDateTimeValue(flightForm.departureAt),
          arrivalAt: toApiDateTimeValue(flightForm.arrivalAt),
          baseFare: Number(flightForm.baseFare)
        },
        accessToken
      );
      setFlightForm(createEmptyFlightForm());
      await loadFlightStatus(date, code.trim().toUpperCase(), accessToken);
      pushToast({
        title: "Đã tạo chuyến bay",
        message: "Chuyến bay mới đã được thêm vào danh sách vận hành.",
        tone: "success"
      });
    } catch (error) {
      setErrorMessage(resolveApiClientErrorMessage(error, "Không thể tạo chuyến bay mới lúc này."));
    } finally {
      setPendingFlightAction(null);
    }
  }

  async function handleSaveFlight(flightId: number) {
    if (!accessToken || pendingFlightAction !== null) {
      return;
    }
    const draft = drafts[flightId];
    if (!draft) {
      return;
    }
    if (draft.baseFare !== null && draft.baseFare < 1) {
      setErrorMessage(THONG_BAO_GIA_KHONG_HOP_LE);
      return;
    }

    setPendingFlightAction(`save-flight-${flightId}`);
    setErrorMessage(null);
    try {
      await updateBackofficeOperationsFlight(flightId, draft, accessToken);
      await loadFlightStatus(date, code.trim().toUpperCase(), accessToken);
      pushToast({
        title: "Đã cập nhật chuyến bay",
        message: "Trạng thái, cổng và ghi chú vận hành đã được lưu.",
        tone: "success"
      });
    } catch (error) {
      setErrorMessage(resolveApiClientErrorMessage(error, "Không thể cập nhật chuyến bay lúc này."));
    } finally {
      setPendingFlightAction(null);
    }
  }

  async function handleCancelFlight(flight: BackofficeOperationsFlightItem) {
    if (!accessToken || pendingFlightAction !== null) {
      return;
    }

    const shouldCancelFlight = window.confirm(
      `Hủy chuyến ${flight.code} sẽ cập nhật booking, vé liên quan, gửi email thông báo và tự tạo yêu cầu hoàn vé chờ duyệt cho các vé đã thanh toán. Bạn có muốn tiếp tục?`
    );

    if (!shouldCancelFlight) {
      return;
    }

    setPendingFlightAction(`cancel-flight-${flight.flightId}`);
    setErrorMessage(null);
    try {
      await cancelBackofficeOperationsFlight(flight.flightId, accessToken);
      await loadFlightStatus(date, code.trim().toUpperCase(), accessToken);
      pushToast({
        title: "Đã hủy chuyến bay",
        message: "Hệ thống đã đồng bộ trạng thái chuyến, booking, email thông báo và yêu cầu hoàn vé liên quan.",
        tone: "success"
      });
    } catch (error) {
      setErrorMessage(resolveApiClientErrorMessage(error, "Không thể hủy chuyến bay lúc này."));
    } finally {
      setPendingFlightAction(null);
    }
  }

  async function handleHideCancelledFlight(flight: BackofficeOperationsFlightItem) {
    if (!accessToken || pendingFlightAction !== null) {
      return;
    }

    const shouldHideFlight = window.confirm(
      `Ẩn chuyến ${flight.code} khỏi giao diện vận hành và khu công khai? Dữ liệu lịch sử vẫn được giữ lại.`
    );

    if (!shouldHideFlight) {
      return;
    }

    setPendingFlightAction(`hide-flight-${flight.flightId}`);
    setErrorMessage(null);
    try {
      await hideCancelledBackofficeOperationsFlight(flight.flightId, accessToken);
      await loadFlightStatus(date, code.trim().toUpperCase(), accessToken);
      pushToast({
        title: "Đã ẩn chuyến bay đã hủy",
        message: "Chuyến bay đã hủy không còn hiển thị trên giao diện vận hành.",
        tone: "success"
      });
    } catch (error) {
      setErrorMessage(resolveApiClientErrorMessage(error, "Không thể ẩn chuyến bay đã hủy lúc này."));
    } finally {
      setPendingFlightAction(null);
    }
  }

  async function handleVoucherFilterSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || pendingVoucherAction !== null) {
      return;
    }
    await loadVouchers(voucherEmail.trim(), voucherCode.trim().toUpperCase(), voucherStatus, accessToken);
  }

  async function handleVoucherCreate() {
    if (!accessToken || pendingVoucherAction !== null) {
      return;
    }

    if (!(voucherForm.discountAmount > 0)) {
      setVoucherErrorMessage(THONG_BAO_GIAM_GIA_KHONG_HOP_LE);
      return;
    }

    setPendingVoucherAction("create-voucher");
    setVoucherErrorMessage(null);
    try {
      await createBackofficeOperationsVoucher(
        {
          ...voucherForm,
          conditions: buildVoucherConditions(conditionForm),
          memberEmail: voucherForm.memberEmail.trim(),
          voucherCode: voucherForm.voucherCode.trim().toUpperCase(),
          title: voucherForm.title.trim(),
          description: voucherForm.description.trim(),
          currency: voucherForm.currency.trim().toUpperCase(),
          expiresAt: toApiDateTimeValue(voucherForm.expiresAt)
        },
        accessToken
      );
      await loadVouchers(voucherEmail.trim(), voucherCode.trim().toUpperCase(), voucherStatus, accessToken);
      setVoucherForm(createEmptyVoucherForm());
      setConditionForm(createVoucherConditionDraft());
      pushToast({
        title: "Đã cấp voucher",
        message: "Voucher mới đã được cấp cho hội viên.",
        tone: "success"
      });
    } catch (error) {
      setVoucherErrorMessage(resolveApiClientErrorMessage(error, "Không thể cấp voucher lúc này."));
    } finally {
      setPendingVoucherAction(null);
    }
  }

  async function handleVoucherSave(voucherId: number) {
    if (!accessToken || pendingVoucherAction !== null) {
      return;
    }
    const draft = voucherDrafts[voucherId];
    const voucher = vouchers.find(item => item.voucherId === voucherId);
    if (!draft || !voucher) {
      return;
    }
    if (getVoucherSource(voucher.source) !== "BIRTHDAY" && !(draft.discountAmount > 0)) {
      setVoucherErrorMessage(THONG_BAO_GIAM_GIA_KHONG_HOP_LE);
      return;
    }

    setPendingVoucherAction(`save-voucher-${voucherId}`);
    setVoucherErrorMessage(null);
    try {
      await updateBackofficeOperationsVoucher(
        voucherId,
        buildBackofficeVoucherUpdatePayload(voucher, {
          title: draft.title,
          description: draft.description,
          discountAmount: draft.discountAmount,
          currency: draft.currency,
          status: draft.status,
          expiresAt: getVoucherSource(voucher.source) === "BIRTHDAY" ? voucher.expiresAt : toApiDateTimeValue(draft.expiresAt),
          ...(getVoucherSource(voucher.source) === "BIRTHDAY" ? {}
            : conditionDrafts[voucherId]?.changed ? { conditions: buildVoucherConditions(conditionDrafts[voucherId].value) }
            : draft.conditions === undefined ? {} : { conditions: draft.conditions })
        }),
        accessToken
      );
      await loadVouchers(voucherEmail.trim(), voucherCode.trim().toUpperCase(), voucherStatus, accessToken);
      pushToast({
        title: "Đã cập nhật voucher",
        message: "Thông tin voucher vận hành đã được lưu.",
        tone: "success"
      });
    } catch (error) {
      setVoucherErrorMessage(resolveApiClientErrorMessage(error, "Không thể cập nhật voucher lúc này."));
    } finally {
      setPendingVoucherAction(null);
    }
  }

  async function handleVoucherRevoke(voucherId: number) {
    if (!accessToken || pendingVoucherAction !== null) {
      return;
    }

    const shouldRevoke = window.confirm(
      "Thu hồi voucher này? Hội viên sẽ không thể tiếp tục sử dụng voucher sau thao tác này."
    );
    if (!shouldRevoke) {
      return;
    }

    setPendingVoucherAction(`revoke-voucher-${voucherId}`);
    setVoucherErrorMessage(null);
    try {
      const updatedVoucher = await revokeBackofficeOperationsVoucher(voucherId, accessToken);
      setVouchers((current) =>
        current.map((voucher) => (voucher.voucherId === voucherId ? updatedVoucher : voucher))
      );
      setVoucherDrafts((current) => ({
        ...current,
        [voucherId]: buildVoucherDraft(updatedVoucher)
      }));
      setConditionDrafts((current) => ({ ...current, [voucherId]: {
        value: createVoucherConditionDraft(updatedVoucher.conditions), changed: false
      } }));
      pushToast({
        title: "Đã thu hồi voucher",
        message: "Voucher đã được chuyển về trạng thái thu hồi an toàn.",
        tone: "success"
      });
    } catch (error) {
      setVoucherErrorMessage(resolveApiClientErrorMessage(error, "Không thể thu hồi voucher lúc này."));
    } finally {
      setPendingVoucherAction(null);
    }
  }

  async function handleVoucherHide(voucher: BackofficeVoucherItem) {
    if (!accessToken || pendingVoucherAction !== null) {
      return;
    }

    const actionLabel = voucher.status === "REVOKED" ? "ẩn voucher đã thu hồi" : "xóa lịch sử voucher đã dùng";
    const shouldHide = window.confirm(`Bạn có chắc muốn ${actionLabel} này khỏi giao diện vận hành?`);
    if (!shouldHide) {
      return;
    }

    setPendingVoucherAction(`hide-voucher-${voucher.voucherId}`);
    setVoucherErrorMessage(null);
    try {
      await hideBackofficeOperationsVoucher(voucher.voucherId, accessToken);
      setVouchers((current) => current.filter((item) => item.voucherId !== voucher.voucherId));
      setVoucherDrafts((current) => {
        const next = { ...current };
        delete next[voucher.voucherId];
        return next;
      });
      pushToast({
        title: voucher.status === "REVOKED" ? "Đã ẩn voucher thu hồi" : "Đã xóa lịch sử voucher",
        message:
          voucher.status === "REVOKED"
            ? "Voucher thu hồi đã được ẩn khỏi danh sách vận hành."
            : "Voucher đã dùng đã được ẩn khỏi danh sách vận hành.",
        tone: "success"
      });
    } catch (error) {
      setVoucherErrorMessage(resolveApiClientErrorMessage(error, "Không thể ẩn voucher khỏi danh sách vận hành."));
    } finally {
      setPendingVoucherAction(null);
    }
  }

  return (
    <section ref={operationsRootRef} className="section">
      <div className="container">
        <div id="operations-overview" className="backoffice-operations-intro">
          <SectionHeading
            eyebrow="Backoffice điều hành"
            title="Vận hành chuyến bay, trạng thái bán và voucher hội viên"
            description="Nhóm operations có thể tạo chuyến, hủy chuyến, ẩn chuyến đã hủy, đồng thời cấp và quản lý voucher đúng theo quy trình vận hành."
            level={1}
          />
        </div>

        <nav ref={operationsNavRef} className="backoffice-local-nav" aria-label="Điều hướng phân khu điều hành">
          <div className="backoffice-local-nav-links">
            {OPERATIONS_NAV_ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={activeOperationsSection === item.id ? "backoffice-local-nav-link active" : "backoffice-local-nav-link"}
                aria-current={activeOperationsSection === item.id ? "location" : undefined}
                onClick={(event) => handleOperationsSectionNavigation(event, item.id)}
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>

        {errorMessage ? (
          <article className="booking-inline-error" role="alert">
            <strong>Không thể xử lý chuyến bay</strong>
            <p>{errorMessage}</p>
          </article>
        ) : null}

        <div className="section-split">
          <article id="operations-create-flight" className="surface-card backoffice-operations-anchor">
            <SectionHeading
              eyebrow="Tạo chuyến mới"
              title="Bổ sung chuyến bay vào hệ thống khai thác"
              description="Chọn tàu bay ACTIVE, nhập hành trình và giá gốc. Số ghế và vùng hạng vé lấy từ layout tàu bay."
            />
            <div className="field-grid compact-grid operations-create-flight-grid">
              <label className="field"><span>Tàu bay cho chuyến mới</span>
                <select value={flightForm.aircraftId ?? ""} onChange={(event) => updateFlightFormField("aircraftId", Number(event.target.value) || null)}>
                  <option value="">Chọn tàu bay ACTIVE</option>
                  {aircraft.filter((item) => item.status === "ACTIVE").map((item) => <option key={item.id} value={item.id}>{item.registrationCode} • {item.aircraftTypeName}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Mã chuyến bay</span>
                <input
                  value={flightForm.code}
                  onChange={(event) => updateFlightFormField("code", event.target.value)}
                  placeholder="Ví dụ: VN6201"
                />
              </label>
              <label className="field">
                <span>Cửa ra tàu</span>
                <input
                  value={flightForm.gate}
                  onChange={(event) => updateFlightFormField("gate", event.target.value)}
                  placeholder="Ví dụ: G8"
                />
              </label>
              <label className="field">
                <span>Sân bay đi</span>
                <input
                  value={flightForm.originCode}
                  onChange={(event) => updateFlightFormField("originCode", event.target.value)}
                  list="goi-y-san-bay-di-operations"
                  autoComplete="off"
                  placeholder="Ví dụ: SGN hoặc Thành phố Hồ Chí Minh"
                />
                <datalist id="goi-y-san-bay-di-operations">
                  {goiYSanBayDi.map((sanBay) => (
                    <option key={sanBay.code} value={sanBay.code}>
                      {`${sanBay.cityName} (${sanBay.code}) - ${sanBay.airportName}`}
                    </option>
                  ))}
                </datalist>
                <small>
                  {dangTaiSanBayDi
                    ? "Đang tải gợi ý sân bay..."
                    : "Nhập mã hoặc tên thành phố để nhận gợi ý mã sân bay."}
                </small>
              </label>
              <label className="field">
                <span>Sân bay đến</span>
                <input
                  value={flightForm.destinationCode}
                  onChange={(event) => updateFlightFormField("destinationCode", event.target.value)}
                  list="goi-y-san-bay-den-operations"
                  autoComplete="off"
                  placeholder="Ví dụ: HAN hoặc Hà Nội"
                />
                <datalist id="goi-y-san-bay-den-operations">
                  {goiYSanBayDen.map((sanBay) => (
                    <option key={sanBay.code} value={sanBay.code}>
                      {`${sanBay.cityName} (${sanBay.code}) - ${sanBay.airportName}`}
                    </option>
                  ))}
                </datalist>
                <small>
                  {dangTaiSanBayDen
                    ? "Đang tải gợi ý sân bay..."
                    : "Nhập mã hoặc tên thành phố để nhận gợi ý mã sân bay."}
                </small>
              </label>
              <label className="field">
                <span>Giá gốc Phổ thông tiết kiệm</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={hienThiOSoTien(flightForm.baseFare)}
                  placeholder="Ví dụ: 1200000"
                  onChange={(event) =>
                    updateFlightFormField("baseFare", capNhatSoTienHopLe(event.target.value))
                  }
                />
              </label>
              <label className="field">
                <span>Giờ cất cánh</span>
                <DateTimeField
                  value={flightForm.departureAt}
                  onChange={(nextValue) => updateFlightFormField("departureAt", nextValue)}
                />
              </label>
              <label className="field">
                <span>Giờ hạ cánh</span>
                <DateTimeField
                  value={flightForm.arrivalAt}
                  onChange={(nextValue) => updateFlightFormField("arrivalAt", nextValue)}
                />
              </label>
              <label className="field result-grid-span-full">
                <span>Ghi chú vận hành</span>
                <textarea
                  className="booking-textarea"
                  rows={2}
                  value={flightForm.note}
                  onChange={(event) => updateFlightFormField("note", event.target.value)}
                  placeholder="Ví dụ: Chuyến bổ sung cuối tuần."
                />
              </label>
            </div>

            <div className="booking-action-list">
              <label className="field-checkbox">
                <input
                  type="checkbox"
                  checked={flightForm.salesOpen}
                  onChange={(event) => updateFlightFormField("salesOpen", event.target.checked)}
                />
                <span>Mở bán ngay sau khi tạo chuyến</span>
              </label>

              <div className="stack-list">
                {taoDanhSachHangVeCoDinh(flightForm.baseFare, aircraftTypes.find((type) => type.id === aircraft.find((item) => item.id === flightForm.aircraftId)?.aircraftTypeId)).map((fareInventory) => (
                  <article
                    key={fareInventory.fareFamily}
                    className={`surface-card admin-nested-card ${layLopMauGoiGia(fareInventory.fareFamily)}`}
                  >
                    <div className="field-grid compact-grid operations-fare-grid">
                      <label className="field">
                        <span>Hạng vé cố định</span>
                        <input value={fareInventory.title} disabled />
                      </label>
                      <label className="field">
                        <span>Số ghế theo layout</span>
                        <input value={fareInventory.totalSeats} disabled />
                      </label>
                      <label className="field">
                        <span>Vùng ghế</span>
                        <input value={`Hàng ${fareInventory.rowStart}-${fareInventory.rowEnd}`} disabled />
                      </label>
                      <label className="field">
                        <span>Giá vé</span>
                        <input value={formatCurrency(fareInventory.price)} disabled />
                      </label>
                    </div>
                  </article>
                ))}
              </div>

              <small className="finance-muted-action operations-fare-note">
                Giá Phổ thông tiết kiệm là giá gốc bạn nhập; Phổ thông linh hoạt cộng 5.000đ và Thương gia cộng 10.000đ. Quota và vùng ghế lấy từ layout đã chọn, không tăng phí chọn ghế.
              </small>

              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleCreateFlight()}
                disabled={pendingFlightAction !== null || !flightForm.aircraftId}
              >
                {pendingFlightAction === "create-flight" ? "Đang tạo chuyến bay..." : "Tạo chuyến bay mới"}
              </button>
            </div>
          </article>

          <article id="operations-flight-lookup" className="surface-card backoffice-operations-anchor">
            <SectionHeading
              eyebrow="Tra cứu vận hành"
              title="Lọc chuyến bay theo mã hoặc ngày"
              description="Dùng bộ lọc này để mở nhanh từng chuyến và thực hiện thao tác cập nhật, hủy hoặc ẩn chuyến đã hủy."
            />
            <form className="stack-list" onSubmit={handleSubmit}>
              <div className="field-grid compact-grid">
                <label className="field">
                  <span>Mã chuyến bay</span>
                  <input
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="Ví dụ: VN5201"
                  />
                </label>
                <label className="field">
                  <span>Ngày bay</span>
                  <DateField value={date} onChange={setDate} />
                </label>
              </div>
              <div className="booking-action-list">
                <button type="submit" className="button button-secondary" disabled={state === "loading" || pendingFlightAction !== null}>
                  {state === "loading" ? "Đang tải..." : "Tải danh sách chuyến bay"}
                </button>
              </div>
            </form>
          </article>
        </div>

        <div className="stack-list">
          {flights.length > 0 ? (
            flights.map((flight) => {
              const draft = drafts[flight.flightId];
              const isWorking = pendingFlightAction?.endsWith(`-${flight.flightId}`) ?? false;
              const isExpanded = expandedFlightIds.has(flight.flightId);
              const statusOptions =
                flight.status === "cancelled"
                  ? STATUS_OPTIONS.filter((option) => option.value === "cancelled")
                  : FLIGHT_UPDATE_STATUS_OPTIONS;
              return (
                <article key={flight.flightId} className="surface-card result-card">
                  {/* Thanh tóm tắt — nhấn để mở/đóng chi tiết */}
                  <button
                    type="button"
                    className="operations-flight-toggle"
                    onClick={() =>
                      setExpandedFlightIds((current) => {
                        const next = new Set(current);
                        if (next.has(flight.flightId)) {
                          next.delete(flight.flightId);
                        } else {
                          next.add(flight.flightId);
                        }
                        return next;
                      })
                    }
                    aria-expanded={isExpanded}
                  >
                    <span className="operations-flight-toggle-icon" aria-hidden="true">
                      {isExpanded ? "▾" : "▸"}
                    </span>
                    <span className="operations-flight-toggle-code">{flight.code}</span>
                    <span className="operations-flight-toggle-route">
                      {flight.from} → {flight.to}
                    </span>
                    <span className="operations-flight-toggle-time">
                      {formatDateTime(flight.departureAt)}
                    </span>
                    <StatusChip tone={toneMap[flight.status as keyof typeof toneMap]} label={flight.statusLabel} />
                  </button>

                  {/* Chi tiết chuyến bay — chỉ hiện khi mở */}
                  {isExpanded ? (
                    <>
                      <div className="result-grid result-grid-rich">
                        <div>
                          <span>Khởi hành</span>
                          <strong>{formatDateTime(flight.departureAt)}</strong>
                        </div>
                        <div>
                          <span>Hạ cánh</span>
                          <strong>{formatDateTime(flight.arrivalAt)}</strong>
                        </div>
                        <div>
                          <span>Cửa ra tàu hiện tại</span>
                          <strong>{flight.gate}</strong>
                        </div>
                        <div>
                          <span>Giá gốc hiện tại</span>
                          <strong>{formatCurrency(flight.baseFare)}</strong>
                        </div>
                      </div>

                      <div className="field-grid compact-grid">
                        <label className="field"><span>Tàu bay đang gán</span>
                          <select value={draft?.aircraftId ?? flight.aircraftId ?? ""} disabled={isWorking}
                            onChange={(event) => setDrafts((current) => ({ ...current, [flight.flightId]: {
                              ...(draft ?? buildFlightDraft(flight)), aircraftId: Number(event.target.value) || null
                            } }))}>
                            <option value="" disabled>Chưa gán tàu bay</option>
                            {aircraft.filter((item) => item.status === "ACTIVE" || item.id === flight.aircraftId).map((item) => (
                              <option key={item.id} value={item.id}>{item.registrationCode} • {item.aircraftTypeName} • {item.status}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span>Trạng thái</span>
                          <select
                            value={draft?.status ?? flight.status}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [flight.flightId]: {
                                  ...(draft ?? buildFlightDraft(flight)),
                                  status: event.target.value
                                }
                              }))
                            }
                            disabled={isWorking}
                          >
                            {statusOptions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="field"><span>Giờ khởi hành</span>
                         <DateTimeField value={draft?.departureAt??toDateTimeLocalValue(flight.departureAt)}
                          onChange={value=>setDrafts(current=>({...current,[flight.flightId]:{
                            ...(draft??buildFlightDraft(flight)),departureAt:value}}))}/>
                        </label>
                        <label className="field"><span>Giờ đến</span>
                         <DateTimeField value={draft?.arrivalAt??toDateTimeLocalValue(flight.arrivalAt)}
                          onChange={value=>setDrafts(current=>({...current,[flight.flightId]:{
                            ...(draft??buildFlightDraft(flight)),arrivalAt:value}}))}/>
                        </label>
                        <label className="field">
                          <span>Cửa ra tàu</span>
                          <input
                            value={draft?.gate ?? flight.gate}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [flight.flightId]: {
                                  ...(draft ?? buildFlightDraft(flight)),
                                  gate: event.target.value
                                }
                              }))
                            }
                            disabled={isWorking}
                          />
                        </label>
                        <label className="field">
                          <span>Giá gốc Phổ thông tiết kiệm</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={hienThiOSoTien(draft?.baseFare ?? flight.baseFare)}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [flight.flightId]: {
                                  ...(draft ?? buildFlightDraft(flight)),
                                  baseFare: capNhatSoTienHopLe(event.target.value)
                                }
                              }))
                            }
                            disabled={isWorking}
                          />
                        </label>

                        <label className="field result-grid-span-full">
                          <span>Ghi chú vận hành</span>
                          <textarea
                            className="booking-textarea"
                            rows={3}
                            value={draft?.note ?? flight.note}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [flight.flightId]: {
                                  ...(draft ?? buildFlightDraft(flight)),
                                  note: event.target.value
                                }
                              }))
                            }
                            disabled={isWorking}
                          />
                        </label>
                      </div>

                      <div className="stack-list">
                        {flight.fareSummaries.map((fareSummary) => (
                          <article
                            key={`${flight.flightId}-${fareSummary.fareFamily}`}
                            className={`surface-card admin-nested-card ${layLopMauGoiGia(fareSummary.fareFamily)}`}
                          >
                            <div className="field-grid compact-grid operations-fare-grid">
                              <label className="field">
                                <span>Hạng vé</span>
                                <input value={fareSummary.title} disabled />
                              </label>
                              <label className="field">
                                <span>Số ghế cố định</span>
                                <input value={fareSummary.totalSeats} disabled />
                              </label>
                              <label className="field">
                                <span>Vùng ghế</span>
                                <input value={`Hàng ${fareSummary.rowStart}-${fareSummary.rowEnd}`} disabled />
                              </label>
                              <label className="field">
                                <span>Giá đang bán</span>
                                <input value={formatCurrency(fareSummary.price)} disabled />
                              </label>
                            </div>
                          </article>
                        ))}
                      </div>

                      <div className="booking-action-list">
                        <label className="field-checkbox">
                          <input
                            type="checkbox"
                            checked={draft?.salesOpen ?? flight.salesOpen}
                            onChange={(event) =>
                              setDrafts((current) => ({
                                ...current,
                                [flight.flightId]: {
                                  ...(draft ?? buildFlightDraft(flight)),
                                  salesOpen: event.target.checked
                                }
                              }))
                            }
                            disabled={isWorking || flight.status === "cancelled"}
                          />
                          <span>Cho phép tiếp tục mở bán trên chuyến này</span>
                        </label>
                        <div className="finance-action-row">
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => void handleSaveFlight(flight.flightId)}
                            disabled={isWorking || pendingFlightAction !== null}
                          >
                            {pendingFlightAction === `save-flight-${flight.flightId}`
                              ? "Đang lưu..."
                              : "Lưu thay đổi vận hành"}
                          </button>
                          {flight.status === "cancelled" ? (
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => void handleHideCancelledFlight(flight)}
                              disabled={isWorking || pendingFlightAction !== null}
                            >
                              {pendingFlightAction === `hide-flight-${flight.flightId}`
                                ? "Đang ẩn..."
                                : "Ẩn chuyến đã hủy"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => void handleCancelFlight(flight)}
                              disabled={isWorking || pendingFlightAction !== null}
                            >
                              {pendingFlightAction === `cancel-flight-${flight.flightId}`
                                ? "Đang hủy chuyến..."
                                : "Hủy chuyến bay"}
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  ) : null}
                </article>
              );
            })
          ) : (
            <article className="surface-card">
              <span className="section-eyebrow">{state === "loading" ? "Đang tải" : "Không có kết quả"}</span>
              <h3>{state === "loading" ? "Đang tải dữ liệu chuyến bay" : "Không có chuyến bay phù hợp"}</h3>
              <p>
                {state === "loading"
                  ? "Vui lòng chờ trong giây lát để tải dữ liệu khai thác."
                  : "Kiểm tra lại ngày bay hoặc mã chuyến bay để tiếp tục tra cứu."}
              </p>
            </article>
          )}
        </div>

        <div className="section-gap" />
        {aircraftError ? <p role="alert">{aircraftError}</p> : null}
        <OperationsAircraftPanel accessToken={accessToken} aircraftTypes={aircraftTypes} aircraft={aircraft}
          onSaved={async () => { if (accessToken) await loadAircraftCatalog(accessToken); }} />
        <div className="section-gap" />
        <BackofficeBaggagePanel />
        <div className="section-gap" />
        <div className="section-split">
          <article className="surface-card">
            <SectionHeading
              eyebrow="Voucher vận hành"
              title="Cấp, chỉnh sửa, thu hồi và dọn lịch sử voucher"
              description="Voucher đã dùng chỉ ẩn khỏi màn operations khi bạn dọn lịch sử, còn hội viên tự quyết định xóa lịch sử bên phía tài khoản của họ."
            />
          </article>

          {voucherErrorMessage ? (
            <article className="booking-inline-error" role="alert">
              <strong>Không thể xử lý voucher</strong>
              <p>{voucherErrorMessage}</p>
            </article>
          ) : null}

          <div className="section-split">
            <article id="operations-create-voucher" className="surface-card backoffice-operations-anchor">
              <SectionHeading
                eyebrow="Tạo voucher mới"
                title="Cấp voucher trực tiếp cho hội viên"
                description="Chỉ cấp cho tài khoản đang là hội viên. Mỗi voucher được theo dõi tới khi dùng hoặc thu hồi."
              />
              <div className="field-grid compact-grid">
                <label className="field">
                  <span>Email hội viên</span>
                  <input
                    value={voucherForm.memberEmail}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        memberEmail: event.target.value
                      }))
                    }
                    placeholder="hoi.vien@gmail.com"
                  />
                </label>
                <label className="field">
                  <span>Mã voucher</span>
                  <input
                    value={voucherForm.voucherCode}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        voucherCode: event.target.value.toUpperCase()
                      }))
                    }
                    placeholder="Ví dụ: OPS52026"
                  />
                </label>
                <label className="field">
                  <span>Giảm giá</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={hienThiOSoTien(voucherForm.discountAmount)}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        discountAmount: capNhatSoTienHopLe(event.target.value)
                      }))
                    }
                  />
                </label>
                <label className="field result-grid-span-full">
                  <span>Tiêu đề</span>
                  <input
                    value={voucherForm.title}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        title: event.target.value
                      }))
                    }
                  />
                </label>
                <label className="field result-grid-span-full">
                  <span>Mô tả</span>
                  <textarea
                    className="booking-textarea"
                    rows={3}
                    value={voucherForm.description}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        description: event.target.value
                      }))
                    }
                  />
                </label>
                <label className="field">
                  <span>Tiền tệ</span>
                  <input
                    value={voucherForm.currency}
                    onChange={(event) =>
                      setVoucherForm((current) => ({
                        ...current,
                        currency: event.target.value.toUpperCase()
                      }))
                    }
                  />
                </label>
                <label className="field">
                  <span>Hết hạn lúc</span>
                  <DateTimeField
                    value={voucherForm.expiresAt}
                    onChange={(nextValue) =>
                      setVoucherForm((current) => ({
                        ...current,
                        expiresAt: nextValue
                      }))
                    }
                  />
                </label>
              </div>
              <VoucherConditionEditor value={conditionForm} onChange={setConditionForm}
                disabled={pendingVoucherAction !== null} currency={voucherForm.currency} />
              <div className="booking-action-list booking-action-list-spacious">
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void handleVoucherCreate()}
                  disabled={pendingVoucherAction !== null}
                >
                  {pendingVoucherAction === "create-voucher" ? "Đang tạo voucher..." : "Cấp voucher cho hội viên"}
                </button>
              </div>
            </article>

            <article id="operations-voucher-lookup" className="surface-card backoffice-operations-anchor">
              <SectionHeading
                eyebrow="Tra cứu voucher"
                title="Lọc nhanh theo hội viên, mã hoặc trạng thái"
                description="Dùng để tìm voucher khả dụng, đang giữ chỗ, đã dùng hoặc đã thu hồi."
              />
              <form className="stack-list" onSubmit={handleVoucherFilterSubmit}>
                <div className="field-grid compact-grid">
                  <label className="field">
                    <span>Email hội viên</span>
                    <input
                      value={voucherEmail}
                      onChange={(event) => setVoucherEmail(event.target.value)}
                      placeholder="hoi.vien@gmail.com"
                    />
                  </label>
                  <label className="field">
                    <span>Mã voucher</span>
                    <input
                      value={voucherCode}
                      onChange={(event) => setVoucherCode(event.target.value.toUpperCase())}
                      placeholder="Ví dụ: OPS52026"
                    />
                  </label>
                  <label className="field">
                    <span>Trạng thái</span>
                    <select value={voucherStatus} onChange={(event) => setVoucherStatus(event.target.value)}>
                      {VOUCHER_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="booking-action-list">
                  <button type="submit" className="button button-secondary" disabled={voucherState === "loading"}>
                    {voucherState === "loading" ? "Đang tải voucher..." : "Tải danh sách voucher"}
                  </button>
                </div>
              </form>
            </article>
          </div>

          <div className="stack-list">
            {vouchers.length > 0 ? (
              vouchers.map((voucher) => {
                const draft = voucherDrafts[voucher.voucherId];
                const displayStatus = getEffectiveVoucherStatus(voucher, voucherPresentationTime);
                const isWorking = pendingVoucherAction?.endsWith(`-${voucher.voucherId}`) ?? false;
                const isUsedVoucher = voucher.status === "USED";
                const isReservedVoucher = voucher.status === "RESERVED";
                const isRevokedVoucher = voucher.status === "REVOKED";
                const canHideVoucher = isUsedVoucher || isRevokedVoucher;
                const isBirthdayVoucher = getVoucherSource(voucher.source) === "BIRTHDAY";
                const isEditableVoucher = canEditVoucherMetadata(voucher);
                const isPolicyEditableVoucher = canEditVoucherPolicy(voucher);

                return (
                  <article key={voucher.voucherId} className="surface-card result-card">
                    <div className="result-top">
                      <div>
                        <span className="section-eyebrow">Voucher {voucher.voucherCode}</span>
                        <h3>{voucher.title}</h3>
                        <p>
                          {voucher.memberDisplayName} · {voucher.memberEmail}
                        </p>
                      </div>
                      <StatusChip tone={resolveVoucherTone(displayStatus)} label={formatVoucherStatus(displayStatus)} />
                    </div>

                    <div className="result-grid result-grid-rich">
                      <div>
                        <span>Giảm giá</span>
                        <strong>{formatCurrency(voucher.discountAmount, voucher.currency)}</strong>
                      </div>
                      <div>
                        <span>Hết hạn</span>
                        <strong>{isBirthdayVoucher && voucherExpiryMillis(voucher.expiresAt) === null ? "Chưa xác minh được hạn sử dụng" : formatDateTime(voucher.expiresAt)}</strong>
                      </div>
                      <div>
                        <span>Booking liên kết</span>
                        <strong>{voucher.bookingCode ?? "Chưa liên kết"}</strong>
                      </div>
                    </div>

                    <VoucherOriginSummary voucher={voucher} showDescription={false} />
                    {isBirthdayVoucher && !isEditableVoucher && !isUsedVoucher && !isReservedVoucher ? <p role="status">
                      Chưa xác minh được chính sách quà sinh nhật để lưu chỉnh sửa. Vui lòng kiểm tra cấu hình voucher.
                    </p> : null}
                    <VoucherConditionSummary voucher={voucher} />
                    {isBirthdayVoucher ? (
                      <p>Chính sách quà sinh nhật do hệ thống quản lý; không thể chỉnh sửa thủ công mức giảm, tiền tệ, điều kiện và hạn sử dụng.</p>
                    ) : (
                      <VoucherConditionEditor value={conditionDrafts[voucher.voucherId]?.value ?? createVoucherConditionDraft(voucher.conditions)}
                        onChange={(value) => setConditionDrafts((current) => ({ ...current, [voucher.voucherId]: { value, changed: true } }))}
                        disabled={pendingVoucherAction !== null} readOnly={!isPolicyEditableVoucher} currency={draft?.currency ?? voucher.currency} />
                    )}
                    <div className="field-grid voucher-edit-grid">
                      <label className="field result-grid-span-full">
                        <span>Tiêu đề</span>
                        <input
                          value={draft?.title ?? voucher.title}
                          onChange={(event) =>
                            setVoucherDrafts((current) => ({
                              ...current,
                              [voucher.voucherId]: {
                                ...(draft ?? buildVoucherDraft(voucher)),
                                title: event.target.value
                              }
                            }))
                          }
                          disabled={isWorking || !isEditableVoucher}
                        />
                      </label>
                      <label className="field result-grid-span-full">
                        <span>Mô tả</span>
                        <textarea
                          className="booking-textarea"
                          rows={3}
                          value={draft?.description ?? voucher.description}
                          onChange={(event) =>
                            setVoucherDrafts((current) => ({
                              ...current,
                              [voucher.voucherId]: {
                                ...(draft ?? buildVoucherDraft(voucher)),
                                description: event.target.value
                              }
                            }))
                          }
                          disabled={isWorking || !isEditableVoucher}
                        />
                      </label>
                      <label className="field">
                        <span>Giảm giá</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={hienThiOSoTien(isBirthdayVoucher ? voucher.discountAmount : draft?.discountAmount ?? voucher.discountAmount)}
                          onChange={(event) =>
                            setVoucherDrafts((current) => ({
                              ...current,
                              [voucher.voucherId]: {
                                ...(draft ?? buildVoucherDraft(voucher)),
                                discountAmount: capNhatSoTienHopLe(event.target.value)
                              }
                            }))
                          }
                          disabled={isWorking || !isPolicyEditableVoucher}
                        />
                      </label>
                      <label className="field">
                        <span>Tiền tệ</span>
                        <input
                          value={isBirthdayVoucher ? voucher.currency : draft?.currency ?? voucher.currency}
                          onChange={(event) =>
                            setVoucherDrafts((current) => ({
                              ...current,
                              [voucher.voucherId]: {
                                ...(draft ?? buildVoucherDraft(voucher)),
                                currency: event.target.value.toUpperCase()
                              }
                            }))
                          }
                          disabled={isWorking || !isPolicyEditableVoucher}
                        />
                      </label>
                      <label className="field">
                        <span>{isEditableVoucher ? "Trạng thái đích" : "Trạng thái hiện tại"}</span>
                        {isEditableVoucher ? (
                          <select
                            value={draft?.status ?? voucher.status}
                            onChange={(event) =>
                              setVoucherDrafts((current) => ({
                                ...current,
                                [voucher.voucherId]: {
                                  ...(draft ?? buildVoucherDraft(voucher)),
                                  status: event.target.value
                                }
                              }))
                            }
                            disabled={isWorking}
                          >
                            {VOUCHER_EDITABLE_STATUS_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input value={formatVoucherStatus(displayStatus)} disabled />
                        )}
                      </label>
                      {isBirthdayVoucher ? (
                        <div className="field result-grid-span-full">
                          <span>Hết hạn lúc (giờ Việt Nam)</span>
                          <strong>{voucherExpiryMillis(voucher.expiresAt) === null ? "Chưa xác minh được hạn sử dụng" : formatDateTime(voucher.expiresAt)}</strong>
                        </div>
                      ) : (
                        <label className="field result-grid-span-full">
                          <span>Hết hạn lúc</span>
                          <DateTimeField
                            value={draft?.expiresAt ?? toDateTimeLocalValue(voucher.expiresAt)}
                            onChange={(nextValue) =>
                              setVoucherDrafts((current) => ({
                                ...current,
                                [voucher.voucherId]: {
                                  ...(draft ?? buildVoucherDraft(voucher)),
                                  expiresAt: nextValue
                                }
                              }))
                            }
                            disabled={isWorking || !isPolicyEditableVoucher}
                          />
                        </label>
                      )}
                    </div>

                    <div className="booking-action-list">
                      <div className="result-grid result-grid-rich">
                        <div>
                          <span>Trạng thái hiệu lực</span>
                          <strong>{formatVoucherStatus(displayStatus)}</strong>
                        </div>
                        <div>
                          <span>Đã dùng lúc</span>
                          <strong>{voucher.usedAt ? formatDateTime(voucher.usedAt) : "Chưa sử dụng"}</strong>
                        </div>
                        <div>
                          <span>Ghi chú vận hành</span>
                          <strong>
                            {isUsedVoucher
                              ? "Có thể xóa lịch sử khỏi màn operations, hội viên vẫn tự quản lý lịch sử của họ."
                              : isReservedVoucher
                                ? "Voucher đang giữ chỗ, cần thu hồi rõ ràng trước khi chỉnh sửa."
                                : isRevokedVoucher
                                  ? "Voucher đã thu hồi, hội viên không còn thấy trong tài khoản."
                                  : "Có thể cập nhật hoặc thu hồi theo chính sách hiện hành."}
                          </strong>
                        </div>
                      </div>
                      <div className="finance-action-row">
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => void handleVoucherSave(voucher.voucherId)}
                          disabled={isWorking || !isEditableVoucher}
                        >
                          {pendingVoucherAction === `save-voucher-${voucher.voucherId}`
                            ? "Đang lưu voucher..."
                            : "Lưu chỉnh sửa voucher"}
                        </button>
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => void handleVoucherRevoke(voucher.voucherId)}
                          disabled={isWorking || isUsedVoucher || isRevokedVoucher}
                        >
                          {pendingVoucherAction === `revoke-voucher-${voucher.voucherId}` ? "Đang thu hồi..." : "Thu hồi voucher"}
                        </button>
                        {canHideVoucher ? (
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => void handleVoucherHide(voucher)}
                            disabled={isWorking}
                          >
                            {pendingVoucherAction === `hide-voucher-${voucher.voucherId}`
                              ? "Đang xử lý..."
                              : isRevokedVoucher
                                ? "Xóa khỏi danh sách"
                                : "Xóa lịch sử voucher"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <article className="surface-card">
                <span className="section-eyebrow">
                  {voucherState === "loading" ? "Đang tải" : "Chưa có voucher"}
                </span>
                <h3>
                  {voucherState === "loading" ? "Đang tải dữ liệu voucher" : "Không có voucher phù hợp"}
                </h3>
                <p>
                  {voucherState === "loading"
                    ? "Vui lòng chờ trong giây lát để tải dữ liệu voucher vận hành."
                    : "Hãy đổi bộ lọc hoặc tạo voucher mới để bắt đầu theo dõi quyền lợi hội viên."}
                </p>
              </article>
            )}
          </div>
          <VoucherStatisticsPanel accessToken={accessToken} />
        </div>
      </div>
    </section>
  );
}
