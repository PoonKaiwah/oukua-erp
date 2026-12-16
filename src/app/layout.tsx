import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "欧跨 ERP · 英国德国跨境情报与选品系统",
  description: "面向亚马逊英国站（UK）与德国站（DE）的自研跨境电商 ERP 系统",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#F9FAFB] text-[#111827]">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
