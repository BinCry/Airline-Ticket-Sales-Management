import { requestApi } from "@/lib/api-client";

export interface PublishedBanner {
  title: string;
  subtitle: string | null;
}

export interface PublishedCard {
  title: string;
  category: string | null;
  summary: string | null;
}

export interface PublishedContent {
  banners: PublishedBanner[];
  articles: PublishedCard[];
  faqCards: PublishedCard[];
}

// Chỉ giữ mục tiếng Việt vì các trang công khai hiện chỉ có tiếng Việt.
export function locMucTiengViet<T extends { title: string }>(danhSach: unknown): T[] {
  if (!Array.isArray(danhSach)) {
    return [];
  }

  return danhSach.filter(
    (muc): muc is T =>
      Boolean(muc) && typeof muc === "object" && typeof muc.title === "string" && muc.locale === "vi"
  );
}

export async function fetchPublishedContent(signal?: AbortSignal): Promise<PublishedContent> {
  const payload = await requestApi<Record<string, unknown>>("/api/cms/homepage", {
    fallbackMessage: "Không tải được nội dung công khai.",
    method: "GET",
    showErrorToast: false,
    signal
  });

  return {
    banners: locMucTiengViet<PublishedBanner>(payload?.banners),
    articles: locMucTiengViet<PublishedCard>(payload?.articles),
    faqCards: locMucTiengViet<PublishedCard>(payload?.faqCards)
  };
}
