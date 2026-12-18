import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MarketPulse", template: "%s | MarketPulse" },
  description: "US market risk, corporate credit and institutional positioning.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
