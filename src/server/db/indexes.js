// MongoDB indexes the app relies on. Created at server start (src/instrumentation.js) and by
// `npm run db:indexes`. createIndex is idempotent, so running this repeatedly is safe.
// Plain module (no "server-only") so the CLI script can import it too.

export const INDEXES = {
  User: [[{ email: 1 }, { unique: true }]],
  AuthCode: [[{ user_id: 1, purpose: 1 }], [{ code_hash: 1 }], [{ expire_at: 1 }, { expireAfterSeconds: 0 }]],
  ContactRequest: [[{ created_date: -1 }], [{ email: 1 }]],
  RateLimit: [[{ expire_at: 1 }, { expireAfterSeconds: 0 }]],
  StaffProfile: [[{ user_id: 1 }], [{ user_email: 1 }], [{ tenant_id: 1, is_active: 1 }]],
  UserRoleAssignment: [[{ staff_id: 1 }], [{ user_id: 1 }], [{ tenant_id: 1, role_key: 1 }]],
  Session: [[{ user_id: 1, status: 1 }], [{ auth_session_id: 1 }]],
  AuthSession: [[{ user_id: 1, revoked_at: 1 }], [{ expire_at: 1 }, { expireAfterSeconds: 0 }]],
  Patient: [[{ tenant_id: 1, mrn: 1 }], [{ tenant_id: 1, family_name: 1 }]],
  Encounter: [[{ tenant_id: 1, patient_id: 1 }], [{ tenant_id: 1, status: 1 }]],
  AuditEvent: [[{ tenant_id: 1, created_date: -1 }], [{ outcome: 1, created_date: -1 }]],
  Invoice: [[{ tenant_id: 1, patient_id: 1 }], [{ tenant_id: 1, status: 1 }]],
  Charge: [[{ tenant_id: 1, invoice_id: 1 }]],
  Payment: [[{ tenant_id: 1, branch_id: 1 }]],
  LabOrder: [[{ tenant_id: 1, status: 1 }]],
  ImagingOrder: [[{ tenant_id: 1, status: 1 }]],
  QueueTicket: [[{ tenant_id: 1, queue_date: 1 }]],
  GatewayPayment: [[{ reference: 1 }], [{ event_id: 1 }]],
  PaymentEvent: [[{ idempotency_key: 1 }]],
};

export async function ensureIndexes(db, log = () => {}) {
  for (const [collection, indexes] of Object.entries(INDEXES)) {
    for (const [keys, options = {}] of indexes) {
      await db.collection(collection).createIndex(keys, options);
    }
    log(collection);
  }
}
