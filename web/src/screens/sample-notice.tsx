export function SampleNotice({ lifecycle }: { lifecycle: string | undefined }) {
  if (lifecycle !== "seeded") return null;
  return (
    <p className="notice sample-note" role="status">
      Made-up sample data. Not your record.
    </p>
  );
}
