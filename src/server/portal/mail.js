import "server-only";
import { renderEmail } from "@/server/emailTemplate";
import { appUrl, sendEmail } from "@/server/mail";

// The emails the portal sends. None of them ever says anything about health, or names a patient:
// the words wait behind sign-in.

export function mailPatientNotice(to) {
  return sendEmail({
    to,
    subject: "You have a new message",
    ...renderEmail({
      preheader: "Log in to view it.",
      heading: "You have a new message",
      paragraphs: ["It is about your patient portal account. Log in to view it."],
      button: { label: "Log in", url: appUrl("/portal") },
      note: "For your safety, we never put health details in an email. If you did not expect this, call or visit your hospital.",
    }),
  });
}

export function mailStaffAlert(to, { headline, message, path }) {
  return sendEmail({
    to,
    subject: headline,
    ...renderEmail({
      preheader: "Log in to HospitalOS to see it.",
      heading: headline,
      paragraphs: [message],
      button: { label: "Open HospitalOS", url: appUrl(path) },
      note: "Patient details are never put in an email. You get this because your hospital named you as responsible.",
    }),
  });
}
