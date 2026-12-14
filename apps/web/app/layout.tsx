import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { FeedbackProvider } from "@/components/feedback";
import "./globals.css";

// Latin subsets of Inter, Arimo, Poppins and DM Sans (all SIL OFL), self-hosted so builds never depend on Google Fonts.
const inter = localFont({
  src: "./fonts/inter.woff2",
  weight: "400 700",
  variable: "--font-inter",
  display: "swap",
});
const arimo = localFont({
  src: "./fonts/arimo-400.woff2",
  weight: "400",
  variable: "--font-arimo",
  display: "swap",
});
const poppins = localFont({
  src: [
    { path: "./fonts/poppins-400.woff2", weight: "400" },
    { path: "./fonts/poppins-500.woff2", weight: "500" },
  ],
  variable: "--font-poppins",
  display: "swap",
});
const dmSans = localFont({
  src: "./fonts/dm-sans.woff2",
  weight: "400 500",
  variable: "--font-dm-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "PaySplit", template: "%s · PaySplit" },
  description: "Route every paycheck automatically with total clarity.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#33a7f5",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${arimo.variable} ${poppins.variable} ${dmSans.variable}`}
    >
      <body className="min-h-dvh font-sans antialiased">
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}
