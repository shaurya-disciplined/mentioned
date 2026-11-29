export function CrisisCard() {
  return (
    <div className="visit-crisis" role="alert" aria-labelledby="crisis-heading">
      <h2 id="crisis-heading" className="visit-card-title">
        Support is available right now
      </h2>
      <p className="notice">
        If you or someone with you is feeling overwhelmed or thinking about self-harm, please reach
        out right away:
      </p>
      <ul className="visit-list" style={{ marginTop: "var(--space-3)" }}>
        <li className="visit-item">
          <strong>Tele-MANAS (India):</strong>{" "}
          <a href="tel:14416">14416</a> (24/7 free, confidential mental health helpline)
        </li>
        <li className="visit-item">
          <strong>Emergency:</strong>{" "}
          <a href="tel:112">112</a>
        </li>
      </ul>
    </div>
  );
}
