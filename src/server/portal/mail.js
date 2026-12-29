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

// Sent to every administrator, so one person cannot quietly redirect the money.
export function mailPayoutChange(to, { facility, where, by }) {
  return sendEmail({
    to,
    subject: "Where patient payments are paid has changed",
    ...renderEmail({
      preheader: `${facility}: check that this was expected.`,
      heading: "The account for patient payments has changed",
      paragraphs: [`Online payments to ${facility} are now paid into the account below.`, "If you did not expect this, turn off online payments now and find out who made the change."],
      details: [
        ["Paid into", where],
        ["Changed by", by],
      ],
      button: { label: "Check online payments", url: appUrl("/admin/payments") },
      note: "Every administrator of the hospital gets this message.",
    }),
  });
}
