import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Household Expenses", description: "Private household expense dashboard" };
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
