import { BackofficeFinancePageClient } from "@/components/backoffice-finance-page-client";
import { BackofficeModuleShell } from "@/components/backoffice-module-shell";

// Thay thế: trước đây trang riêng này trả thẳng nội dung (ghi đè route [module]) nên thiếu
// thanh điều hướng phân hệ nổi như /backoffice/sales và /backoffice/support.
export default function BackofficeFinancePage() {
  return (
    <BackofficeModuleShell>
      <BackofficeFinancePageClient />
    </BackofficeModuleShell>
  );
}
