// Lets a phone install the patient portal on its home screen.
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0d5e53"/><path d="M226 136h60v90h90v60h-90v90h-60v-90h-90v-60h90z" fill="#fff"/></svg>`;

export function GET() {
  return Response.json(
    {
      id: "/portal",
      name: "Patient portal",
      short_name: "My health",
      start_url: "/portal",
      scope: "/",
      display: "standalone",
      background_color: "#f3f6f5",
      theme_color: "#0d5e53",
      icons: [{ src: `data:image/svg+xml,${encodeURIComponent(ICON)}`, sizes: "any", type: "image/svg+xml", purpose: "any" }],
    },
    { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=86400" } },
  );
}
