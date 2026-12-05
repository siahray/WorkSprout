import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthLinkCatcher } from "@/components/auth-link-catcher";
import { CookieConsent } from "@/components/cookie-consent";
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
  title: "WorkSprout — clients, time tracking, and invoices in one place",
  description:
    "WorkSprout brings clients, projects, time tracking, and invoicing into one simple tool for freelancers and small teams. Join the free beta.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AuthLinkCatcher />
        {children}
        <CookieConsent />
      </body>
    </html>
  );
}
