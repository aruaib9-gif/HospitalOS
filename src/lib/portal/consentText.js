// The words a patient agrees to. Change a text and its version together: every
// record keeps the version that was on the screen. The hospital's lawyer or data
// protection officer must approve these before go-live.
export const CONSENT_TEXTS = {
  portal_terms: {
    version: "2026-12",
    title: "Portal terms",
    button: "I agree",
    paragraphs: [
      "This portal shows information your hospital has about you. It is not for emergencies. In an emergency, go to the nearest hospital.",
      "Keep your sign-in private. Do not let other people use your account. You can let someone help you under People.",
      "Tell the hospital at once if you think someone else has opened your account.",
    ],
  },
  privacy_notice: {
    version: "2026-12",
    title: "Privacy notice",
    button: "I have read this",
    paragraphs: [
      "The hospital keeps your health record to care for you. It does not ask your permission for this, because the law allows it: the Nigeria Data Protection Act 2023, and its 2025 directive (GAID), let health workers bound by secrecy use health information to give care, protect life and meet legal duties.",
      "Only staff who need your record may open it. Each time someone opens it, the system keeps a note of who and when.",
      "Some things do need your permission: research, sharing with others, and health tips or offers. You choose these below and can change your mind at any time.",
      "You may ask for a copy of your data, ask us to correct it, or complain to the hospital or to the Nigeria Data Protection Commission.",
    ],
  },
  research: { version: "2026-12", title: "Research", paragraphs: ["Researchers approved by the hospital may use my record for health research. Saying no does not change my care."] },
  marketing: { version: "2026-12", title: "Health tips and offers", paragraphs: ["The hospital may send me health tips, screening news and offers."] },
  sharing: { version: "2026-12", title: "Share my information", paragraphs: ["The hospital may share only what I tick here, only with the place I name, and only until the date I choose."] },
};

export const SHARE_SCOPES = {
  appointments: "Appointment dates",
  fitness: "Fitness for work or school",
  results: "Test results",
  summary: "Visit summaries",
};
