"use client";

import { useEffect, useState } from "react";

import { SectionHeading } from "@/components/section-heading";
import { fetchPublishedContent, type PublishedContent } from "@/lib/public-cms-api";

export function PublishedContentSection() {
  const [content, setContent] = useState<PublishedContent | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // Nội dung này chỉ bổ sung cho trang chủ, nên khi lỗi thì ẩn cả khối.
    fetchPublishedContent(controller.signal).then(setContent).catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (!content || content.banners.length + content.articles.length === 0) {
    return null;
  }

  return (
    <section className="section" aria-label="Tin từ Vietnam Airlines">
      <div className="container">
        <SectionHeading eyebrow="Thông báo" title="Tin từ Vietnam Airlines" />
        <div className="published-content-grid">
          {content.banners.map((banner, index) => (
            <article key={`banner-${index}`} className="surface-card published-content-banner">
              <h3>{banner.title}</h3>
              {banner.subtitle ? <p>{banner.subtitle}</p> : null}
            </article>
          ))}
          {content.articles.map((article, index) => (
            <article key={`article-${index}`} className="surface-card">
              {article.category ? <span className="pill">{article.category}</span> : null}
              <h3>{article.title}</h3>
              {article.summary ? <p>{article.summary}</p> : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
