// One titled list in the patient's record.
export default function RecordList({ title, empty, items, render }) {
  return (
    <section>
      <h2 className="text-[18px] font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-[15px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
          {items.map((item) => (
            <li key={item.id} className="px-4 py-3">
              {render(item)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
