# Kế hoạch đợt 1: trợ lý tra dữ liệu thật

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khách hỏi chuyến bay, tình trạng chuyến hoặc đặt chỗ trong khung chat và nhận dữ liệu thật của hệ thống.

**Architecture:** Trình duyệt tự nhận ý định bằng luật, rồi gọi các API công khai hoặc API của khách đang có. Chỉ câu không thuộc ba việc trên mới gửi tới `/api/chatbot` (câu hỏi thường gặp, thời tiết, AI du lịch). Nhờ vậy AI hỏng không ảnh hưởng tra cứu, và mã đặt chỗ không đi qua máy chủ chat.

**Tech Stack:** Next.js 16.3, React 19, TypeScript 5.9, Vitest 4, Playwright 1.55. Không thêm thư viện.

**Spec:** `docs/superpowers/specs/2027-01-02-chat-ho-tro-design.md`, mục 3.1 và "Đợt 1" ở mục 9.

**Hướng đợt 2 (bảng và API mới):** `docs/superpowers/plans/2027-01-02-chat-dot-2-huong-bang-va-api.md`.

## Global Constraints

- Chỉ sửa `apps/web`. Không đổi API, cơ sở dữ liệu, thư viện, cấu hình môi trường hay CI.
- Trợ lý không đặt vé, thanh toán, hoàn vé hay đổi vé.
- Không lấy được dữ liệu thì nói rõ là không lấy được; không bịa giờ, giá, trạng thái.
- Tin hỏi về đặt chỗ và câu trả lời của nó không được gửi tới `/api/chatbot`.
- Tối đa 3 thẻ chuyến, mặc định 1 người lớn, một chiều.
- Tổng thời gian chờ AI: 6 giây.
- Tổng đài `1900 6868`, email `support@vietnam-airlines.vn`.
- Comment mã bằng tiếng Việt. Commit dạng `type(scope):mô tả tiếng Việt có dấu`, không có dòng đồng tác giả.
- Trước khi sửa một hàm có sẵn: `node .gitnexus/run.cjs impact "<hàm>" --direction upstream --repo .`. Trước khi commit: `node .gitnexus/run.cjs detect-changes --scope all --repo .`.
- **Chỉ commit khi người dùng đã cho phép.** Chưa được phép thì bỏ qua bước Commit và để thay đổi trong thư mục làm việc.

Lệnh test chạy từ `apps/web`.

### Hai hàm có rủi ro cao theo GitNexus (đo ngày 02/01/2027)

| Hàm | Mức | Cách giữ an toàn |
|---|---|---|
| `isWeatherQuestion` | CRITICAL | Chỉ bớt từ khóa; mọi nơi gọi đều thuộc chat; có test câu thời tiết cũ |
| `fetchManageBooking` | CRITICAL | Chỉ thêm tham số thứ tư không bắt buộc; trang Quản lý đặt chỗ và Check-in không đổi lời gọi |

### Điều kiện trước khi bắt đầu

Các bản sửa đang chưa commit phải vào `main` bằng PR riêng trước, vì đợt này cũng sửa `globals.css`. Sau đó tạo nhánh `feat/chat-tro-ly-du-lieu-that` từ `main`.

## Review Focus

1. Khách dán OTP 6 số hoặc số điện thoại: không được coi là mã đặt chỗ. → Task 2
2. "Hoàn vé Sài Gòn Hà Nội" là hỏi sau bán, không được trả danh sách chuyến. → Task 3
3. Đăng xuất khi câu hỏi đặt chỗ còn đang tải: kết quả không được hiện ra sau đó. → Task 7
4. Chữ gõ kiểu khác: "Hoà/Hòa", dấu tách rời (NFD), "vịnh Hạ Long" không phải Vinh, "hạn" không phải HAN. → Task 2
5. `sessionStorage` bị chặn hoặc chứa dữ liệu hỏng: chat vẫn mở với lời chào. → Task 6

## Các tệp

| Tệp | Việc |
|---|---|
| `src/lib/chatbot-shared.ts` (sửa) | Kiểu dùng chung, nhận câu hỏi thời tiết |
| `src/lib/chat-assistant-parse.ts` (mới) | Đọc địa điểm, ngày, mã chuyến, mã đặt chỗ từ câu chữ |
| `src/lib/chat-assistant-intent.ts` (mới) | Quyết định khách muốn gì, nhớ phần đã nói |
| `src/lib/chat-assistant-reply.ts` (mới) | Gọi API, tạo câu trả lời và thẻ |
| `src/lib/chat-assistant-storage.ts` (mới) | Giữ cuộc trò chuyện trong `sessionStorage` |
| `src/components/chat-message-view.tsx` (mới) | Vẽ một tin, thẻ chuyến, thẻ đặt chỗ, nút |
| `src/components/chatbot-widget.tsx` (sửa) | Nối các phần trên |
| `src/app/api/chatbot/route.ts`, `src/lib/chatbot-weather.ts`, `chatbot-travel.ts`, `chatbot-support.ts`, `manage-booking-api.ts`, `src/app/globals.css` (sửa) | Xem từng task |

---

### Task 1: Hết nhầm thời tiết và hết hướng dẫn sai

**Files:**
- Modify: `src/lib/chatbot-shared.ts`, `src/lib/chatbot-weather.ts`, `src/app/api/chatbot/route.ts`, `src/components/chatbot-widget.tsx`, `src/lib/chatbot-support.ts:329,383`
- Test: `tests/unit/chatbot-route.test.ts`, `tests/unit/chatbot-weather.test.ts`, `tests/unit/chatbot-support.test.ts`

**Interfaces:**
- Produces: `looksLikeWeatherQuestion(message: string): boolean` trong `chatbot-shared.ts`

- [ ] **Step 1: Viết test lỗi**

```ts
// chatbot-route.test.ts
it.each(["chuyen SGN HAN may gio bay", "Mấy giờ mở quầy check-in?", "bay gio toi can hoan ve"])(
  "không coi câu hỏi giờ giấc là thời tiết: %s",
  (content) => {
    expect(resolveEffectiveMode("support", [{ role: "user", content }])).toBe("support");
  }
);

it.each(["thoi tiet Da Nang", "Nhiệt độ ở Huế", "Độ ẩm Hà Nội", "Sức gió ở Nha Trang"])(
  "vẫn nhận câu hỏi thời tiết: %s",
  (content) => {
    expect(resolveEffectiveMode("support", [{ role: "user", content }])).toBe("travel");
  }
);

// chatbot-support.test.ts
it("hướng dẫn tra đặt chỗ bằng email và OTP", () => {
  const { reply } = buildSupportReply([{ role: "user", content: "Tôi muốn tra cứu mã đặt chỗ" }]);
  expect(reply).toContain("email");
  expect(reply).toContain("OTP");
  expect(reply).not.toContain("họ tên");
});
```

Nếu câu cuối khớp một FAQ thay vì mục "Quản lý đặt chỗ", dùng câu đang khớp mục đó trong các test sẵn có.

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chatbot-route.test.ts tests/unit/chatbot-support.test.ts`
Expected: FAIL ở "may gio bay" (nhận `travel`) và ở câu hướng dẫn còn "họ tên".

- [ ] **Step 3: Sửa**

- `looksLikeWeatherQuestion` chuẩn hóa NFC, chữ thường, rồi tìm một trong các cụm: `thời tiết`, `thoi tiet`, `nhiệt độ`, `nhiet do`, `độ ẩm`, `do am`, `sức gió`, `suc gio`.
- `isWeatherQuestion` giữ tên, chỉ gọi hàm trên. Xóa `weatherKeywords` và hai hàm `looksLikeWeatherRequest` trùng nhau ở route và widget. Trong biểu thức của `extractFreeformWeatherLocation`, đổi `gió|gio` thành `sức gió|suc gio`.
- `chatbot-support.ts:329`, thay toàn bộ câu trả lời bằng:

```
Để tra cứu đặt chỗ, bạn cần mã đặt chỗ 6 ký tự và email liên hệ đã dùng khi đặt vé. Hệ thống gửi mã OTP tới email đó để xác minh. Nếu đã đăng nhập đúng tài khoản có email này, bạn xem được ngay mà không cần OTP.

Nếu không tìm thấy, hãy kiểm tra lại mã và email, hoặc liên hệ hỗ trợ để nhân viên kiểm tra thêm.
```

- `chatbot-support.ts:383`: đổi "họ tên hành khách và mã OTP nếu hệ thống yêu cầu xác minh" thành "email liên hệ và mã OTP gửi tới email đó".

- [ ] **Step 4: Chạy lại toàn bộ test chat**

Run: `npx vitest run tests/unit/chatbot`
Expected: PASS

- [ ] **Step 5: Commit** `fix(chat):sửa nhận nhầm thời tiết và hướng dẫn tra đặt chỗ`

---

### Task 2: Đọc địa điểm, ngày và mã từ câu chữ

**Files:**
- Create: `src/lib/chat-assistant-parse.ts`
- Test: `tests/unit/chat-assistant-parse.test.ts`

**Interfaces:**
- Consumes: `addDaysToIsoDate` từ `public-flight-date.ts`
- Produces:

```ts
export interface ChatLocation { code: string; name: string }
export interface LocationMention extends ChatLocation { start: number; end: number } // vị trí từ, end không tính
export type ParsedDate =
  | { status: "none" } | { status: "invalid" }
  | { status: "valid"; isoDate: string } | { status: "past"; isoDate: string };
export interface ChatToken { raw: string; plain: string } // plain: chữ thường, bỏ dấu

export function tokenizeChatText(text: string): ChatToken[];
export function findLocations(text: string): LocationMention[];
export function parseTravelDate(text: string, todayIso: string): ParsedDate;
export function findFlightCode(text: string): string | null;
export function findBookingCode(text: string, hasBookingPhrase: boolean): string | null;
```

- [ ] **Step 1: Viết test lỗi**

```ts
const codes = (text: string) => findLocations(text).map((item) => item.code);

it.each([
  ["Sài Gòn đi Hà Nội", ["SGN", "HAN"]],
  ["tp.hcm ra ha noi", ["SGN", "HAN"]],
  ["TP HCM - Huế", ["SGN", "HUI"]],
  ["SGN HAN", ["SGN", "HAN"]],
  ["chuyen sgn han", ["SGN", "HAN"]],
  ["Thanh Hoá đi Tuy Hòa", ["THD", "TBB"]],
  ["Đà Nẵng".normalize("NFD"), ["DAD"]],
  ["đi vịnh Hạ Long", []],
  ["hết hạn thanh toán", []],
  ["thuê xe", []]
])("nhận địa điểm trong %s", (text, expected) => expect(codes(text)).toEqual(expected));

it.each([
  ["hôm nay", "2027-01-02"], ["ngày mai", "2027-01-03"], ["mai", "2027-01-03"],
  ["ngày kia", "2027-01-04"], ["5/1", "2027-01-05"], ["5-1", "2027-01-05"],
  ["2/1", "2027-01-02"], ["1/1", "2028-01-01"], ["05/01/2027", "2027-01-05"],
  ["ngày 5 tháng 1", "2027-01-05"]
])("đọc ngày %s", (text, isoDate) =>
  expect(parseTravelDate(text, "2027-01-02")).toEqual({ status: "valid", isoDate }));

it("phân biệt ngày sai, ngày đã qua và không có ngày", () => {
  expect(parseTravelDate("31/2", "2027-01-02")).toEqual({ status: "invalid" });
  expect(parseTravelDate("01/01/2026", "2027-01-02")).toEqual({ status: "past", isoDate: "2026-01-01" });
  expect(parseTravelDate("3 ngày 2 đêm", "2027-01-02")).toEqual({ status: "none" });
});

it("nhận mã chuyến", () => {
  expect(findFlightCode("Chuyến at02270103 có trễ không?")).toBe("AT02270103");
  expect(findFlightCode("VN 5201")).toBe("VN5201");
  expect(findFlightCode("MRV5JD")).toBeNull();
});

it.each([
  ["Kiểm tra mã đặt chỗ MRV5JD", true, "MRV5JD"],
  ["mã đặt chỗ abcdef", true, "ABCDEF"],
  ["mrv5jd", false, "MRV5JD"],
  ["ABCDEF", false, "ABCDEF"],
  ["abcdef", false, null],
  ["234567", false, null],
  ["234567", true, null],
  ["0912345678", true, null],
  ["VN5201", false, null],
  ["PLEIKU", false, null],
  ["Tôi muốn tra cứu mã đặt chỗ", true, null]
])("nhận mã đặt chỗ trong %s", (text, phrase, expected) =>
  expect(findBookingCode(text, phrase)).toBe(expected));
```

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chat-assistant-parse.test.ts`
Expected: FAIL, chưa có tệp `chat-assistant-parse`.

- [ ] **Step 3: Viết các hàm theo quy tắc sau**

**Địa điểm.** Bảng cố định lấy theo các migration hiện có, so cụm dài trước:

| Mã | Tên và cách gọi khác |
|---|---|
| SGN | Thành phố Hồ Chí Minh; Hồ Chí Minh, Sài Gòn, Saigon, TP HCM, TPHCM, HCM, Tân Sơn Nhất |
| HAN | Hà Nội; Hanoi, Nội Bài |
| DAD | Đà Nẵng; Danang |
| CXR | Nha Trang; Cam Ranh |
| PQC, HUI, DLI | Phú Quốc; Huế, Phú Bài; Đà Lạt, Liên Khương |
| HPH, VCA, VII | Hải Phòng, Cát Bi; Cần Thơ; Vinh |
| THD, UIH, TBB | Thanh Hóa, Thọ Xuân; Quy Nhơn, Phù Cát; Tuy Hòa |
| VCS, VDH, VCL | Côn Đảo; Đồng Hới; Chu Lai |
| BMV, PXU, CAH | Buôn Ma Thuột; Pleiku; Cà Mau |
| VKG, DIN | Rạch Giá; Điện Biên, Điện Biên Phủ |

- Tách từ tại mọi ký tự không phải chữ hoặc số. So theo từng từ, không so chuỗi con.
- Từ khách gõ **không dấu** thì so với cách viết không dấu. Từ **có dấu** thì phải trùng cả dấu, sau khi đưa `oá/oà` và `óa/òa` về cùng dạng. Nhờ vậy "vịnh" khác "Vinh".
- Mã 3 chữ: nhận khi khách gõ hoa, hoặc khi gõ thường mà hai mã đứng cạnh nhau ("sgn han").

**Ngày.** `d/m`, `d-m`, `d/m/yyyy`, `d-m-yyyy`, `ngày d tháng m`, và các từ `hôm nay`, `mai`, `ngày mai`, `ngày kia`, `mốt`, có hoặc không dấu. Không có năm thì lấy năm nay nếu ngày chưa qua, không thì năm sau. Ngày không tồn tại là `invalid`.

**Mã chuyến.** `AT` + 8 số, hoặc `VN`/`QC` + 3 đến 4 số; cho phép một dấu cách sau chữ; trả về chữ hoa không dấu cách.

**Mã đặt chỗ.** Từ gồm đúng 6 chữ hoặc số ASCII, có ít nhất một chữ cái. Không có cụm đặt chỗ thì cả tin chỉ được gồm đúng từ đó, không phải mã chuyến hay địa điểm, và mã toàn chữ phải gõ hoa. Có cụm đặt chỗ thì lấy từ có cả chữ lẫn số, hoặc toàn chữ hoa; mã toàn chữ thường chỉ nhận khi đứng ngay sau cụm.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/unit/chat-assistant-parse.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** `feat(chat):đọc địa điểm, ngày và mã từ câu hỏi`

---

### Task 3: Nhận ý định và nhớ phần đã nói

**Files:**
- Create: `src/lib/chat-assistant-intent.ts`
- Test: `tests/unit/chat-assistant-intent.test.ts`

**Interfaces:**
- Consumes: Task 1 `looksLikeWeatherQuestion`; Task 2 toàn bộ
- Produces:

```ts
export interface FlightSlots {
  from: ChatLocation | null; to: ChatLocation | null; date: string | null;
  awaiting: "from" | "to" | "date" | null;
}
export const EMPTY_FLIGHT_SLOTS: FlightSlots;
export type ChatIntent =
  | { kind: "staff" }
  | { kind: "booking"; code: string | null }
  | { kind: "flight-status"; code: string }
  | { kind: "flight-search"; slots: FlightSlots; problem: "invalid-date" | "past-date" | "same-place" | null }
  | { kind: "none" };
export function resolveChatIntent(message: string, slots: FlightSlots, todayIso: string): ChatIntent;
```

- [ ] **Step 1: Viết test lỗi**

```ts
const TODAY = "2027-01-02";
const ask = (text: string, slots = EMPTY_FLIGHT_SLOTS) => resolveChatIntent(text, slots, TODAY);

it.each([
  ["Cho tôi gặp nhân viên", "staff"],
  ["Tôi muốn nói chuyện với người thật", "staff"],
  ["Kiểm tra mã đặt chỗ MRV5JD", "booking"],
  ["Tôi muốn tra cứu mã đặt chỗ", "booking"],
  ["Chuyến AT02270103 có bị trễ không?", "flight-status"],
  ["VN5201", "flight-status"],
  ["chuyen SGN HAN may gio bay", "flight-search"],
  ["Có vé đi Đà Nẵng không?", "flight-search"],
  ["Hoàn vé Sài Gòn Hà Nội", "none"],
  ["Hành lý chuyến Sài Gòn đi Hà Nội bao nhiêu kg?", "none"],
  ["Nhân viên có kiểm tra hành lý không?", "none"],
  ["Đi Đà Nẵng hay Phú Quốc thì hợp?", "none"],
  ["Gợi ý đi biển 3 ngày 2 đêm từ TP.HCM", "none"],
  ["Gợi ý cho gia đình ở Đà Nẵng", "none"],
  ["bay gio Da Nang co gi choi", "none"],
  ["Thời tiết Hà Nội ngày mai", "none"]
])("%s → %s", (text, kind) => expect(ask(text).kind).toBe(kind));

it("tách đúng điểm đi, điểm đến và ngày", () => {
  expect(ask("Ngày 5/1 có chuyến nào từ Sài Gòn đi Hà Nội, giá bao nhiêu?")).toMatchObject({
    problem: null,
    slots: { from: { code: "SGN" }, to: { code: "HAN" }, date: "2027-01-05", awaiting: null }
  });
  expect(ask("bay đến Hà Nội từ Huế ngày mai")).toMatchObject({
    slots: { from: { code: "HUI" }, to: { code: "HAN" } }
  });
});

it("hỏi từng phần còn thiếu và nhớ phần đã nói", () => {
  const first = ask("Tôi muốn mua vé đi Hà Nội");
  expect(first).toMatchObject({ slots: { to: { code: "HAN" }, awaiting: "from" } });
  const second = ask("Huế", (first as { slots: FlightSlots }).slots);
  expect(second).toMatchObject({ slots: { from: { code: "HUI" }, awaiting: "date" } });
  const third = ask("mai", (second as { slots: FlightSlots }).slots);
  expect(third).toMatchObject({ slots: { date: "2027-01-03", awaiting: null } });
  expect(ask("còn ngày 6/1 thì sao?", (third as { slots: FlightSlots }).slots)).toMatchObject({
    kind: "flight-search", slots: { from: { code: "HUI" }, date: "2027-01-06" }
  });
});

it("báo ngày sai, ngày đã qua và hai điểm trùng nhau", () => {
  expect(ask("SGN đi HAN 31/2")).toMatchObject({ problem: "invalid-date", slots: { awaiting: "date" } });
  expect(ask("SGN đi HAN 01/01/2026")).toMatchObject({ problem: "past-date", slots: { awaiting: "date" } });
  expect(ask("Sài Gòn đi TP.HCM mai")).toMatchObject({ problem: "same-place", slots: { awaiting: "to" } });
});
```

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chat-assistant-intent.test.ts`
Expected: FAIL, chưa có tệp.

- [ ] **Step 3: Viết `resolveChatIntent`, xét theo đúng thứ tự**

1. **staff:** "người thật", "tổng đài", "hotline", "tư vấn viên"; hoặc "nhân viên" đi cùng `gặp`, `nói chuyện`, `liên hệ`, `chat`, `gọi`; hoặc tin chỉ là "nhân viên".
2. **booking:** có mã đặt chỗ (Task 2); hoặc cụm "mã đặt chỗ", "booking", "PNR" đi cùng `tra`, `kiểm tra`, `xem`, `tìm`.
3. **flight-status:** có mã chuyến.
4. **Dừng, trả `none`:** câu thời tiết; hoặc có từ sau bán `hoàn`, `đổi`, `hủy`, `hành lý`, `check-in`, `thủ tục`, `thanh toán`, `voucher`.
5. **flight-search**, khi có một trong các điều sau:
   - từ về chuyến (`chuyến`, `vé`, `bay`, `giá vé`, `lịch bay`) kèm ít nhất một địa điểm. Không dùng riêng từ `giá` vì trùng "gia đình"; bỏ qua `bay` trong "bay gio" (bây giờ) trừ khi trước đó là "gio";
   - hai địa điểm nối bằng `đi`, `đến`, `tới`, `ra`, `vào`, `về`, `-`, `→` hoặc đứng cạnh nhau. Nối bằng `hay`, `hoặc`, `và` thì không tính;
   - đang chờ (`awaiting`) và tin có địa điểm hoặc ngày;
   - đã có đủ ba phần và tin chỉ nhắc ngày mới.
6. Còn lại `none`.

Gán điểm: địa điểm đứng sau `từ` là điểm đi. Hai địa điểm không có `từ` thì theo thứ tự. Một địa điểm không có `từ` thì điền vào phần đang chờ, không chờ gì thì là điểm đến. Mọi cụm từ so cả có dấu và không dấu theo cách của Task 2. Phần còn thiếu được hỏi theo thứ tự `from`, `to`, `date`.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/unit/chat-assistant-intent.test.ts tests/unit/chat-assistant-parse.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** `feat(chat):nhận ý định tra chuyến, đặt chỗ và gặp nhân viên`

---

### Task 4: Trả lời bằng dữ liệu thật

**Files:**
- Create: `src/lib/chat-assistant-reply.ts`
- Modify: `src/lib/manage-booking-api.ts` (`fetchManageBooking`), `src/lib/chatbot-shared.ts`
- Test: `tests/unit/chat-assistant-reply.test.ts`

**Interfaces:**
- Consumes: Task 3 `ChatIntent`, `FlightSlots`; có sẵn `fetchFlightSearch`, `taoDuongDanTimChuyenBay`, `fetchFlightStatus`, `taoDuongDanTinhTrangChuyenBay`, `createBookingHandoffUrl`, `createHandoffSegmentFromFlight`, `formatCurrency`, `formatDate`, `formatDateTime`
- Produces, trong `chatbot-shared.ts`:

```ts
export interface ChatPromptAction { prompt: string; label: string } // bấm là gửi câu này
export type ChatWidgetAction = ChatbotAction | ChatPromptAction;
export interface ChatFlightCard {
  flightId: number; code: string; departureTime: string; arrivalTime: string;
  price: number; seatsLeft: number; href: string | null; // null khi hết chỗ
}
export interface ChatBookingCard {
  code: string; statusLabel: string; totalAmount: number;
  segments: { code: string; route: string; departureLabel: string }[];
}
```

Trong `chat-assistant-reply.ts`:

```ts
export interface AssistantReply {
  reply: string; actions?: ChatWidgetAction[];
  flights?: ChatFlightCard[]; booking?: ChatBookingCard;
  slots: FlightSlots; isPrivate: boolean;
}
export function buildAssistantReply(
  intent: Exclude<ChatIntent, { kind: "none" }>,
  context: { slots: FlightSlots; session: AuthSession | null }
): Promise<AssistantReply>;
```

`fetchManageBooking` có thêm tham số thứ tư `options?: { showErrorToast?: boolean }`, chuyển thẳng xuống `requestApi`.

- [ ] **Step 1: Viết test lỗi** (giả lập bốn hàm gọi API bằng `vi.mock`)

Mỗi dòng là một test:

| Tình huống | Khẳng định |
|---|---|
| Đủ SGN, HAN, 2027-01-05; API trả 4 chuyến | `fetchFlightSearch` nhận 1 người lớn, `one_way`; `flights` có 3 thẻ; `reply` là "Có 4 chuyến từ Thành phố Hồ Chí Minh đến Hà Nội ngày 05/01/2027. Dưới đây là 3 chuyến đầu:"; có nút "Xem tất cả" với đúng đường dẫn `/search?...` |
| Một chuyến còn 120, 36, 0 ghế với giá 5000, 10000, 15000 | `seatsLeft` 156, `price` 5000 |
| Giá rẻ nhất đã hết ghế | `price` lấy hạng rẻ nhất còn ghế |
| Mọi hạng đều 0 ghế | `href` là `null`, `price` là `baseFare` |
| API trả 0 chuyến | `reply` chứa "chưa có chuyến đang mở bán"; không có thẻ |
| Thiếu điểm đi / điểm đến / ngày | "Bạn muốn bay từ đâu?" / "Bạn muốn bay đến đâu?" / "Bạn muốn bay ngày nào? Ví dụ: 5/1 hoặc ngày mai."; không gọi API |
| `invalid-date`, `past-date`, `same-place` | "Ngày này không có trong lịch…", "Ngày này đã qua…", "Điểm đi và điểm đến đang trùng nhau…"; không gọi API |
| Tìm chuyến bị lỗi mạng | `reply` chứa "chưa lấy được danh sách chuyến"; vẫn có nút `/search?...`; không có giờ hay giá |
| Tình trạng chuyến có dữ liệu | `reply` có mã, chặng, giờ đi, giờ đến, cửa, `statusLabel` |
| Tình trạng: API 404 | "Mình không tìm thấy chuyến AT02270103." |
| Tình trạng: danh sách rỗng | "không còn hiển thị trên trang tra cứu"; không khẳng định trễ hay hủy |
| Đặt chỗ, chưa đăng nhập | không gọi API; nút `/manage-booking?bookingCode=MRV5JD`; `isPrivate` là `true` |
| Đặt chỗ, tài khoản không có quyền `customer.self_service` | như chưa đăng nhập, không gọi API |
| Đặt chỗ, đã đăng nhập | gọi `fetchManageBooking("MRV5JD", token, undefined, { showErrorToast: false })`; thẻ có chặng, giờ đi, trạng thái, tổng tiền; `JSON.stringify(kết quả)` không chứa tên hành khách hay email liên hệ |
| Đặt chỗ: API 404 | "không thấy đặt chỗ này trong tài khoản của bạn"; có nút tra bằng OTP |
| Đặt chỗ: API 401 | mời đăng nhập lại, nút `/login` |
| Đặt chỗ không có mã | xin mã, nói cần email và OTP nếu chưa đăng nhập; `isPrivate` là `true` |
| Gặp nhân viên | `actions` là `tel:19006868` và `mailto:support@vietnam-airlines.vn` |
| API không phản hồi trong 10 giây (`vi.useFakeTimers`) | trả câu "chưa lấy được", không treo |

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chat-assistant-reply.test.ts`
Expected: FAIL, chưa có tệp.

- [ ] **Step 3: Viết mã**

- Chuyến hiển thị theo thứ tự API trả về, lấy từ `outboundFlights`.
- `href` của thẻ tạo bằng `createBookingHandoffUrl(criteria, [createHandoffSegmentFromFlight(flight)])`, giống nút ở trang kết quả.
- Nhãn trạng thái đặt chỗ: `held` "Đã giữ chỗ", `ticketed` "Đã xuất vé", `refund_pending` "Đang chờ duyệt hoàn vé", `cancelled` "Đã hủy".
- Ngoài `staff`, mọi câu trả lời kết thúc bằng nút `{ prompt: "Gặp nhân viên", label: "Gặp nhân viên" }`.
- Giới hạn 10 giây bằng `Promise.race` trong tệp này, không sửa `requestApi`.

- [ ] **Step 4: Chạy lại, kèm test cũ của đặt chỗ**

Run: `npx vitest run tests/unit/chat-assistant-reply.test.ts && npx vitest run tests/unit -t "booking"`
Expected: PASS

- [ ] **Step 5: Commit** `feat(chat):trả lời chuyến bay và đặt chỗ bằng dữ liệu thật`

---

### Task 5: AI trả lời nhanh và không nhận mã đặt chỗ

**Files:**
- Modify: `src/lib/chatbot-travel.ts`, `src/lib/chatbot-shared.ts`, `src/app/api/chatbot/route.ts`
- Test: `tests/unit/chatbot-travel.test.ts`, `tests/unit/chatbot-shared.test.ts` (mới)

**Interfaces:**
- Consumes: Task 2 `findFlightCode`
- Produces: `redactBookingCodes(text: string): string` trong `chatbot-shared.ts`

Widget đã giữ lại tin riêng tư ở Task 7. Việc che mã ở máy chủ là lớp thứ hai, cho trường hợp mã nằm trong một câu không được nhận là hỏi đặt chỗ.

- [ ] **Step 1: Viết test lỗi**

```ts
it("che mã đặt chỗ nhưng giữ mã chuyến và chữ thường", () => {
  expect(redactBookingCodes("Đơn MRV5JD bay VN5201 đi biển 3N2Đ"))
    .toBe("Đơn [mã đặt chỗ] bay VN5201 đi biển 3N2Đ");
});

it("chỉ chờ AI tổng cộng 6 giây dù có hai model", async () => {
  vi.useFakeTimers();
  getGeminiModelMock.mockReturnValue("model-khac"); // hàng đợi có 2 model
  vi.stubGlobal("fetch", vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new Error("hết giờ")));
  })));
  const pending = buildTravelReply([{ role: "user", content: "Gợi ý đi biển" }]);
  await vi.advanceTimersByTimeAsync(6000);
  expect((await pending).reply).toContain("Bạn có thể thử các hướng sau");
});

it("không gửi mã đặt chỗ sang Gemini", async () => {
  // fetch giả trả một câu trả lời hợp lệ, lưu lại init.body
  await buildTravelReply([{ role: "user", content: "Đơn MRV5JD, gợi ý đi chơi" }]);
  expect(sentBody).not.toContain("MRV5JD");
});
```

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chatbot-travel.test.ts tests/unit/chatbot-shared.test.ts`
Expected: FAIL: chưa có `redactBookingCodes`; câu trả lời chưa xong sau 6 giây; `sentBody` còn mã.

- [ ] **Step 3: Sửa**

- Thay `GEMINI_TIMEOUT_MS` bằng `GEMINI_TOTAL_TIMEOUT_MS = 6000`. Dùng một `AbortController` với `setTimeout` chung cho mọi model (test giả lập được; `AbortSignal.timeout` thì không). Hết giờ thì dừng hàng đợi. Xóa bộ hẹn giờ khi xong.
- `redactBookingCodes`: thay mỗi từ đúng 6 ký tự ASCII có cả chữ lẫn số, không phải mã chuyến, bằng `[mã đặt chỗ]`. Gọi trong `sanitizeMessages` của route và trước khi tạo `contents` cho Gemini.
- Giữ nguyên dòng ghi log `[chatbot-travel]` để tìm nguyên nhân AI không phản hồi.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/unit/chatbot`
Expected: PASS

- [ ] **Step 5: Commit** `fix(chat):giới hạn thời gian chờ AI và che mã đặt chỗ`

---

### Task 6: Giữ cuộc trò chuyện khi chuyển trang

**Files:**
- Create: `src/lib/chat-assistant-storage.ts`
- Test: `tests/unit/chat-assistant-storage.test.ts`

**Interfaces:**
- Consumes: `FlightSlots`, `ChatMode`, các kiểu thẻ ở Task 4
- Produces:

```ts
export interface StoredChatMessage {
  id: string; role: ChatAuthor; content: string; actions?: ChatWidgetAction[];
  flights?: ChatFlightCard[]; booking?: ChatBookingCard; isPrivate?: boolean; pending?: boolean;
}
export interface StoredConversation {
  messagesByMode: Record<ChatMode, StoredChatMessage[]>;
  slotsByMode: Record<ChatMode, FlightSlots>;
}
export const CHAT_STORAGE_KEY = "qlvmb.chat.assistant.v1";
export function loadConversation(storage: Storage | undefined, userId: number | null): StoredConversation | null;
export function saveConversation(storage: Storage | undefined, userId: number | null, value: StoredConversation): void;
export function clearConversation(storage: Storage | undefined): void;
```

- [ ] **Step 1: Viết test lỗi** (mỗi dòng một test)

- Lưu rồi đọc với cùng `userId` trả lại đúng nội dung.
- Lưu với `userId` 7, đọc với 8 hoặc `null`: trả `null` và khóa đã bị xóa.
- Lưu khi chưa đăng nhập (`null`), đọc với 7: vẫn trả nội dung.
- Tin `pending` không được lưu.
- 45 tin trong một chế độ: chỉ giữ 40 tin cuối.
- JSON hỏng, sai cấu trúc, hoặc `href` không bắt đầu bằng `/`, `tel:`, `mailto:`: trả `null`.
- `storage` là `undefined`, hoặc `getItem`/`setItem` ném lỗi: không ném ra ngoài, trả `null`.

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chat-assistant-storage.test.ts`
Expected: FAIL, chưa có tệp.

- [ ] **Step 3: Viết ba hàm.** Nội dung lưu là `{ userId, messagesByMode, slotsByMode }`.

- [ ] **Step 4: Chạy lại.** Expected: PASS

- [ ] **Step 5: Commit** `feat(chat):giữ cuộc trò chuyện khi chuyển trang`

---

### Task 7: Nối vào khung chat

**Files:**
- Create: `src/components/chat-message-view.tsx`, `tests/e2e/chat-assistant.spec.ts`
- Modify: `src/components/chatbot-widget.tsx`, `src/lib/chatbot-shared.ts` (nhãn), `src/app/globals.css`
- Test: `tests/unit/chatbot-widget.test.ts`

**Interfaces:**
- Consumes: Task 3 `resolveChatIntent`, `EMPTY_FLIGHT_SLOTS`; Task 4 `buildAssistantReply`; Task 6 toàn bộ; có sẵn `loadValidAuthSession`, `AUTH_SESSION_UPDATED_EVENT`, `getVietnamTodayIso`
- Produces:

```ts
// chat-message-view.tsx
export function ChatMessageView(props: {
  message: StoredChatMessage; disabled: boolean; onPrompt: (prompt: string) => void;
}): React.JSX.Element;
// chatbot-widget.tsx
export function buildOutboundMessages(messages: StoredChatMessage[]): ChatbotApiMessage[]; // bỏ isPrivate và pending
```

- [ ] **Step 1: Viết test lỗi**

Đơn vị: `buildOutboundMessages` bỏ tin `isPrivate` và `pending`, giữ thứ tự còn lại.

E2E, giả lập API bằng `page.route` như `flight-lookup.spec.ts`, đăng nhập bằng hàm có sẵn trong `e2e-helpers.ts`. Mỗi dòng một test:

1. "Ngày 5/1 có chuyến nào từ Sài Gòn đi Hà Nội?" hiện thẻ có giờ, giá, số ghế; không có yêu cầu nào tới `/api/chatbot`. Ngày trong câu hỏi lấy theo ngày mai của lúc chạy test, không viết cứng.
2. Bấm "Chọn chuyến này" chuyển trang mà không tải lại: đặt `window.__chatMarker = 1` trước, sau khi chuyển vẫn còn; tin cũ vẫn thấy. Tải lại trang, tin cũ vẫn thấy.
3. Hỏi "Tôi muốn mua vé đi Hà Nội", trả lời "Huế", rồi "ngày mai": ra thẻ chuyến.
4. Đã đăng nhập, hỏi "Kiểm tra mã đặt chỗ MRV5JD": hiện thẻ đặt chỗ. Hỏi tiếp "gợi ý đi biển" ở tab Du lịch và một câu FAQ ở tab Hỗ trợ: nội dung gửi tới `/api/chatbot` không có "MRV5JD".
5. Xóa phiên đăng nhập và phát `qlvmb:auth-session-updated`: thẻ đặt chỗ biến mất, `sessionStorage` không còn "MRV5JD".
6. Như trên, nhưng đăng xuất khi API đặt chỗ đang được giữ lại chưa trả: sau khi trả, thẻ không hiện.
7. Làm mới phiên của cùng một người (cùng `user.id`): cuộc trò chuyện còn nguyên.
8. "Cho tôi gặp nhân viên" hiện liên kết `tel:19006868` và email.
9. API tìm chuyến trả 500: có câu "chưa lấy được", nút "Xem tất cả", không có thông báo lỗi góc màn hình.
10. Ở 390×844 và 320×700: khung chat không tràn ngang; nút trong thẻ cao ít nhất 44px; đi được bằng phím Tab và Enter.

- [ ] **Step 2: Chạy, xác nhận báo lỗi**

Run: `npx vitest run tests/unit/chatbot-widget.test.ts` và `npx playwright test tests/e2e/chat-assistant.spec.ts --project=chromium-desktop --reporter=line`
Expected: FAIL: chưa có `buildOutboundMessages`; không thấy thẻ chuyến.

- [ ] **Step 3: Viết mã**

- **Gửi tin:** gọi `resolveChatIntent` trước. `none` thì gửi `/api/chatbot` như cũ với `buildOutboundMessages`. Loại khác thì gọi `buildAssistantReply`. Với `booking`, đánh dấu `isPrivate` cả tin của khách lẫn câu trả lời.
- **Nhãn chờ:** "Đang tìm chuyến bay...", "Đang xem tình trạng chuyến...", "Đang xem đặt chỗ...".
- **Giữ nội dung:** lần vẽ đầu dùng lời chào để khớp với máy chủ; đọc `sessionStorage` trong `useEffect`; chỉ bắt đầu lưu sau khi đã đọc xong.
- **Đổi người dùng:** nghe `AUTH_SESSION_UPDATED_EVENT` và `storage`. Nếu trước đó có `user.id` và nay khác, xóa nội dung, xóa lưu trữ, tăng biến đếm phiên. Kết quả trả về mang số đếm cũ thì bỏ. Từ chưa đăng nhập sang đăng nhập thì giữ.
- **Liên kết:** `/...` dùng `Link` của Next; `tel:` và `mailto:` dùng `<a>`; `prompt` dùng `<button>` gọi `onPrompt`.
- **Chữ:** nhãn tab đổi thành "Hỗ trợ" và "Du lịch"; câu gợi ý đầu của tab Hỗ trợ thành "Tìm chuyến từ Sài Gòn đi Hà Nội ngày mai". Câu "Gemini đang bận hoặc chưa phản hồi..." đổi thành "Gợi ý du lịch đang chậm. Bạn thử lại sau ít phút nhé." Chưa thêm tab Nhân viên ở đợt này.
- **CSS:** chỉ thêm lớp mới trong phạm vi `.chatbot-root`: `.chat-flight-card`, `.chat-booking-card`.

- [ ] **Step 4: Chạy lại**

Run: như Step 2, thêm `npx playwright test tests/e2e/responsive-ui.spec.ts --reporter=line -g "trợ lý"`
Expected: PASS

- [ ] **Step 5: Chạy toàn bộ kiểm tra của web**

Run song song: `npx tsc --noEmit`, `npx vitest run`. Sau đó: `npx playwright test --reporter=line`. Nếu chia phần E2E bằng máy chủ tự chạy, hai tệp `audit-log` và `payment-integrity` vẫn phải chạy bằng cấu hình chuẩn.
Expected: tất cả PASS, không có test mới bị bỏ qua.

- [ ] **Step 6: Commit** `feat(chat):hiển thị thẻ chuyến bay và đặt chỗ trong khung chat`

---

## Xong đợt 1 khi

- Bốn câu hỏi ở mục 1 của thiết kế cho kết quả đúng. Riêng câu gợi ý du lịch: có gợi ý của AI, hoặc gợi ý dự phòng trong khoảng 6 giây.
- Toàn bộ test đạt, đã xem khung chat ở máy tính và điện thoại.
- PR mô tả hai hàm rủi ro cao ở đầu kế hoạch.

Sau khi phát hành, thử lại đúng các câu hỏi đó trên trang thật, chỉ xem, không tạo đặt chỗ.

## Các lựa chọn khi lập kế hoạch

1. Trình duyệt gọi thẳng API chuyến bay, không qua máy chủ chat. Nhờ vậy phiên đăng nhập và mã đặt chỗ không đi qua đó.
2. Danh sách địa điểm là bảng cố định 21 sân bay. Thêm sân bay mới phải cập nhật bảng này.
3. "VN5201" gõ một mình là mã chuyến. Muốn tra như mã đặt chỗ thì viết "mã đặt chỗ VN5201".
4. Tài khoản nhân viên hỏi mã đặt chỗ trong chat sẽ được dẫn sang trang tra cứu, không hiện thẻ.
5. Dữ liệu thời tiết vẫn có giới hạn 8 giây riêng, không tính vào 6 giây của AI.
6. Chỉ nhận mã chuyến bắt đầu bằng AT, VN hoặc QC, là các mã của lịch bay đang có. Nếu bộ phận vận hành tạo chuyến với đầu mã khác, phải bổ sung vào quy tắc ở Task 2.
