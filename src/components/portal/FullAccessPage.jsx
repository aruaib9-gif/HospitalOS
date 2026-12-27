import PersonPage from "@/components/portal/PersonPage";

// Results, medicines and documents. The server refuses them to anyone with
// less than full access; this says so in plain words.
export default function FullAccessPage({ title, children }) {
  return (
    <PersonPage title={title}>
      {(person) =>
        person.scope === "full" ? (
          children(person)
        ) : (
          <p className="rounded-xl bg-muted px-4 py-3">Your access to this record does not include {title.toLowerCase()}. The patient or the hospital can change this.</p>
        )
      }
    </PersonPage>
  );
}
