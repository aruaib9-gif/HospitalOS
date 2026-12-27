// Pages that open without signing in, reached by a printed or scanned code. The code in the
// address is the only key, so it is kept out of search engines and out of the Referer header.
export const metadata = {
  title: "HospitalOS",
  robots: { index: false },
  referrer: "no-referrer",
};

export default function PublicLayout({ children }) {
  return children;
}
