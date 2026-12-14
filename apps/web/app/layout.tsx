import type { Metadata, Viewport } from "next";
import { Arimo, DM_Sans, Inter, Poppins } from "next/font/google";
import type { ReactNode } from "react";
import { FeedbackProvider } from "@/components/feedback";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});
const arimo = Arimo({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-arimo",
  display: "swap",
});
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-poppins",
  display: "swap",
});
const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500"],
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
