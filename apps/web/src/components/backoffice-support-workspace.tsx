"use client";

import { useState } from "react";

import { BackofficeSupportChat } from "@/components/backoffice-support-chat";
import { BackofficeSupportPageClient } from "@/components/backoffice-support-page-client";

const sections = [
  { key: "chat", label: "Trò chuyện" },
  { key: "email", label: "Email vé" }
] as const;

export function BackofficeSupportWorkspace() {
  const [section, setSection] = useState<(typeof sections)[number]["key"]>("chat");

  return (
    <>
      <div className="container">
        <div className="support-section-switch" role="group" aria-label="Mục chăm sóc khách hàng">
          {sections.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className="support-section-button"
              aria-pressed={section === key}
              onClick={() => setSection(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {section === "chat" ? <BackofficeSupportChat /> : <BackofficeSupportPageClient />}
    </>
  );
}
