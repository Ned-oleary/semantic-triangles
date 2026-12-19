import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { Suspense } from "react";
import { description, shareImage, siteOrigin } from "@/lib/site";
import "@fontsource-variable/dm-sans/standard.css";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await siteOrigin(),
    applicationName: "Tupple",
    robots: { "max-image-preview": "large" },
  };
}

async function SiteInfo() {
  const origin = await siteOrigin();
  const data = {
    "@context": "https://schema.org",
    "@type": ["WebSite", "VideoGame"],
    name: "Tupple",
    url: origin,
    image: new URL(shareImage.url, origin).href,
    description,
    genre: "Word game",
    gamePlatform: "Web browser",
    inLanguage: "en",
    isAccessibleForFree: true,
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="antialiased">
      <body>
        <Suspense fallback={null}>
          <SiteInfo />
        </Suspense>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
