export function SampleNotice({ lifecycle }: { lifecycle: string | undefined }) {
  if (lifecycle !== "seeded") return null;
  return (
    <p className="notice sample-note" role="status">
      This is a made-up sample, so you can look around. It is not your record.
    </p>
  );
}
