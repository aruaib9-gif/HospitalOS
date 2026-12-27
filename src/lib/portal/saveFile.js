// Saves a file the server sent, on the phone or computer. `pdf` holds the bytes
// in base64, whatever the type.
export function savePdf({ name, pdf, type = "application/pdf" }) {
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
