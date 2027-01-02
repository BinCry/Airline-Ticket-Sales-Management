import type { ChatbotAction } from "@/lib/chatbot-shared";

export const SUPPORT_HOTLINE = "1900 6868";
export const SUPPORT_EMAIL = "support@vietnam-airlines.vn";

export const supportContactActions: ChatbotAction[] = [
  { href: `tel:${SUPPORT_HOTLINE.replace(/\s/g, "")}`, label: `Gọi ${SUPPORT_HOTLINE}` },
  { href: `mailto:${SUPPORT_EMAIL}`, label: "Gửi email" }
];
