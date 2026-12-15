import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://farm.sthirvaa.com"),
  // Local dev server gets its own tab title so it isn't mistaken for the live site.
  title: process.env.NODE_ENV === "development" ? "LOCALHOST" : "Sthirvaa Farms | Fresh Farm Milk, Halasahalli, Hoskote",
  description:
    "Fresh farm milk, country eggs and flowers from our own farm in Halasahalli, Hoskote. Open daily 7 AM–5:30 PM. Free farm visits.",
  icons: {
    icon: "/favicon.svg",
  },
  openGraph: {
    title: "Sthirvaa Farms — Fresh Farm Milk in Halasahalli, Hoskote",
    description: "Fresh farm milk, country eggs and flowers at the farm. Free farm visits.",
    url: "https://farm.sthirvaa.com/",
    siteName: "Sthirvaa Farms",
    locale: "en_IN",
    type: "website",
  },
};

// Facts come from the business facts sheet; keep identical to Google/Bing listings.
const farmJsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  additionalType: "https://schema.org/Farm",
  name: "Sthirvaa Farms",
  url: "https://farm.sthirvaa.com/",
  telephone: "+918431182353",
  description:
    "Working dairy farm in Halasahalli, Hoskote selling fresh farm milk, country eggs and cattle feed (wheat bran, Cargill feeds) at the farm. Free farm visits.",
  address: {
    "@type": "PostalAddress",
    streetAddress: "Sugulamma Temple Road, behind HRS Store, Halasahalli",
    addressLocality: "Hoskote",
    addressRegion: "Karnataka",
    postalCode: "562114",
    addressCountry: "IN",
  },
  geo: { "@type": "GeoCoordinates", latitude: 13.0932112, longitude: 77.8354828 },
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      opens: "07:00",
      closes: "17:30",
    },
  ],
  foundingDate: "2026-06-29",
  parentOrganization: { "@type": "Organization", name: "Sthirvaa Group Private Limited" },
  sameAs: ["https://www.instagram.com/cowandco.hosakota"],
};

import { NotificationProvider } from "@/components/NotificationContext";
import SsoHandler from "@/components/SsoHandler";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(farmJsonLd) }}
        />
        <SsoHandler />
        <NotificationProvider>
          {children}
        </NotificationProvider>
      </body>
    </html>
  );
}
