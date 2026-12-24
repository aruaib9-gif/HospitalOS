// Analyser adapter seam. No driver ships in Release 1: results are entered by
// hand. An ASTM E1394 / HL7 v2 driver is written against this contract and the
// server function `enterResult`, which re-computes the range and the flag for the
// patient — an analyser can never assert its own flag or reference range.
//
// Message shape expected from a driver (one result per test):
//   {
//     analyserId: "Sysmex XN-330",
//     barcode: "MRN-000123",        // matched to the sample, never to a typed name
//     loincCode: "718-7",
//     value: "9.8",
//     unit: "g/dL",
//     measuredAt: "2026-12-19T09:12:00Z",
//     flag: "L"                     // advisory only; discarded
//   }

export const ANALYSER_ADAPTER_CONTRACT = {
  transports: ["ASTM E1394 over TCP/serial", "HL7 v2.5 ORU^R01 over MLLP"],
  matching: "barcode on the specimen label must equal the sample barcode and the patient MRN",
  idempotency: "one accepted message per order; a repeat is treated as a correction",
  onMismatch: "reject the message and raise a bench exception; never guess the patient",
};

// Normalises a driver message into the payload `enterResult` accepts. Pure: no
// I/O, so it is safe to unit-test and to call from a driver in any runtime.
export function toResultPayload(message) {
  if (!message || typeof message !== "object") {
    throw new Error("Analyser message is empty.");
  }
  const { analyserId, barcode, loincCode, value } = message;
  if (!loincCode) throw new Error("Analyser message has no LOINC code.");
  if (!barcode) throw new Error("Analyser message has no specimen barcode.");
  if (value === undefined || value === null || String(value).trim() === "") {
    throw new Error("Analyser message has no result value.");
  }

  return {
    barcode: String(barcode).trim().toUpperCase(),
    loincCode: String(loincCode).trim(),
    value: String(value).trim(),
    unit: message.unit ? String(message.unit).trim() : undefined,
    method: analyserId ? `Analyser: ${analyserId}` : "Analyser",
    analyserId: analyserId || "",
    measuredAt: message.measuredAt || "",
    // The analyser's own flag is advisory; the server recomputes it.
    reportedFlag: message.flag || "",
  };
}