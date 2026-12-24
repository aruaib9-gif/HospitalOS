import { z } from "zod";
import { errorResponse, ValidationError } from "@/server/action";
import { getDb } from "@/server/db/store";
import { sendEmail } from "@/server/mail";
import { renderEmail } from "@/server/emailTemplate";
import { assertSameOrigin, clientIp, rateLimit } from "@/server/security";

// POST /api/contact: the "Talk to us" form on the landing page. Each enquiry is saved (so none
// is lost if email fails) and emailed to the team inbox with Reply-To set to the visitor.
// Nothing is ever sent to the address a visitor types, so the form can't be used to spam others.

export const dynamic = "force-dynamic";

const INBOX = process.env.CONTACT_INBOX || "hello@hospitalos.com.ng";

const FACILITY_TYPES = {
  private_hospital: "Private hospital",
  clinic: "Clinic",
  public_hospital: "Public hospital",
  corporate: "Corporate health centre",
  other: "Other",
};

// One line, no control characters (keeps the email subject and headers clean).
const line = (min, max) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .transform((v) => v.replace(/\p{Cc}+/gu, " "));

const schema = z.object({
  name: line(2, 100),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: line(0, 30).optional().default(""),
  facility: line(2, 150),
  facility_type: z.enum(Object.keys(FACILITY_TYPES)),
  message: z.string().trim().min(10).max(3000),
  // Honeypot: hidden from people, filled in by bots.
  website: z.string().max(200).optional().default(""),
});

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const ip = clientIp(request);
    await rateLimit(`contact:ip:${ip}`, { limit: 5, windowSeconds: 3600 });

    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ValidationError(parsed.error.issues);
    const data = parsed.data;

    // A bot filled the hidden field: answer as if it worked and keep nothing.
    if (data.website) return Response.json({ ok: true });

    await rateLimit(`contact:email:${data.email}`, { limit: 3, windowSeconds: 3600 });

    const type = FACILITY_TYPES[data.facility_type];
    const enquiry = await getDb().ContactRequest.create({
      name: data.name,
      email: data.email,
      phone: data.phone,
      facility: data.facility,
      facility_type: data.facility_type,
      message: data.message,
      ip_address: ip,
      user_agent: (request.headers.get("user-agent") || "").slice(0, 300),
      status: "new",
    });

    try {
      await sendEmail({
        to: INBOX,
        replyTo: data.email,
        subject: `New enquiry: ${data.facility} (${type})`,
        ...renderEmail({
          preheader: `${data.name} from ${data.facility}: ${data.message.slice(0, 90)}`,
          heading: "New website enquiry",
          paragraphs: [`${data.name} sent an enquiry from the HospitalOS website.`],
          details: [
            ["Name", data.name],
            ["Email", data.email],
            ["Phone", data.phone || "-"],
            ["Facility", data.facility],
            ["Type", type],
            ["Message", data.message],
          ],
          note: `Reply to this email to answer ${data.name} directly. Reference: ${enquiry.id}`,
        }),
      });
      await getDb().ContactRequest.update(enquiry.id, { emailed: true });
    } catch (err) {
      // Saved already; the team can still find it in the database.
      console.error("[contact] email to the team inbox failed:", err.message);
      await getDb().ContactRequest.update(enquiry.id, { emailed: false });
    }

    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
