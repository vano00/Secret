import type { Metadata } from "next";
import "../styles/variables.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Secret Weekend",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
