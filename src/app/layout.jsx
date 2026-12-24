import "@/index.css";
import Providers from "./providers";

export const metadata = {
  title: "HospitalOS",
  description: "HospitalOS — a multi-tenant hospital information system and EMR for Nigerian healthcare facilities.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0e2b27",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:ital,wght@0,400..700;1,400..600&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
