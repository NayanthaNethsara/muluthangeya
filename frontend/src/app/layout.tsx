import type { Metadata } from "next";
import { Noto_Sans_Sinhala, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const notoSansSinhala = Noto_Sans_Sinhala({
  subsets: ["sinhala", "latin"],
  variable: "--font-sinhala",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Muluthangeya | Sinhala Kitchen Guide",
  description:
    "Turn English YouTube cooking videos into voice-first Sinhala kitchen guides with metric measurements and local ingredient equivalents.",
  referrer: "strict-origin-when-cross-origin",
  icons: {
    icon: "/muluthangeya-logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${notoSansSinhala.variable}`}
    >
      <body className="min-h-dvh bg-background text-foreground antialiased selection:bg-primary selection:text-primary-foreground">
        {children}
      </body>
    </html>
  );
}
