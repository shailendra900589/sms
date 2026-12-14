import "./globals.css";

export const metadata = {
  title: "Super Bond Micro Services Foundation",
  description: "Microfinance Association",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
