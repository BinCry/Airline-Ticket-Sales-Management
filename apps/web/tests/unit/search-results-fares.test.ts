import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { SearchResultsPageClient } from "@/components/search-results-page-client";
import type { ApiFlightCard, ApiFlightSearchCriteria, ApiFlightSearchResponse } from "@qlvmb/shared-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}));

const criteria: ApiFlightSearchCriteria = {
  from: "SGN", to: "HAN", departureDate: "2030-01-10", returnDate: "", tripType: "one_way",
  adultCount: 1, childCount: 0, infantCount: 0
};
const fare = { inventoryId: 1, fareFamily: "pho_thong_tiet_kiem", title: "Phổ thông tiết kiệm", price: 0, currency: "VND", seatsLeft: 0, perks: ["7kg hành lý xách tay"] };
const flight = {
  flightId: 1, code: "VN123", from: "SGN", to: "HAN", departureAt: "2030-01-10T08:00:00+07:00", arrivalAt: "2030-01-10T10:10:00+07:00",
  duration: "2h 10m", status: "scheduled", statusLabel: "Đúng lịch", terminal: "T1", gate: "A1", fares: [{ ...fare, price: 990000, seatsLeft: 9 }]
} as unknown as ApiFlightCard;

function dungTrang(flights: ApiFlightCard[]) {
  const searchData = {
    tripType: "one_way", from: "SGN", to: "HAN", filters: [], flights, outboundFlights: flights, returnFlights: [], fares: [fare], criteria
  } as unknown as ApiFlightSearchResponse;
  return renderToStaticMarkup(createElement(SearchResultsPageClient, {
    criteria, notice: null, searchData, searchError: null, selectedOutboundFlightId: null
  }));
}

it("không có chuyến bay thì không hiện bảng so sánh giá 0 đồng", () => {
  expect(dungTrang([])).not.toContain("7kg hành lý xách tay");
});

it("có chuyến bay thì vẫn hiện bảng so sánh giá", () => {
  expect(dungTrang([flight])).toContain("7kg hành lý xách tay");
});
