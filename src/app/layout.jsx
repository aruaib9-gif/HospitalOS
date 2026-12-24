import { IBM_Plex_Mono, Montserrat, Poppins } from "next/font/google";
import "@/index.css";
import Providers from "./providers";

// Self-hosted by next/font at build time: no request to Google from the browser.
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", display: "swap" });
const poppins = Poppins({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-poppins", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-mono", display: "swap" });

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
    <html lang="en" className={`${montserrat.variable} ${poppins.variable} ${plexMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
