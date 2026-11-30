import { Card } from "../../../ui/card";
import "../../care.css";

export interface ConsentPanelProps {
  idPrefix: string;
  heading?: string;
  consentChecked: boolean;
  consentAt?: string;
  onConsentChange: (checked: boolean) => void;
  showClashToggle?: boolean;
  clashCheckEnabled?: boolean;
  onClashCheckChange?: (enabled: boolean) => void;
  disabled?: boolean;
}

export function ConsentPanel({
  idPrefix,
  heading = "Doctor recording consent",
  consentChecked,
  consentAt,
  onConsentChange,
  showClashToggle = false,
  clashCheckEnabled = true,
  onClashCheckChange,
  disabled = false,
}: ConsentPanelProps) {
  const consentId = `${idPrefix}-consent`;
  const clashId = `${idPrefix}-clash-toggle`;

  return (
    <Card>
      <div className="visit-col">
        <h2 className="visit-card-title">{heading}</h2>
        <label className="visit-checkbox-row" htmlFor={consentId}>
          <input
            id={consentId}
            type="checkbox"
            checked={consentChecked}
            disabled={disabled}
            onChange={(e) => onConsentChange(e.target.checked)}
          />
          <span>I asked my doctor and they agreed to recording.</span>
        </label>
        {consentChecked && consentAt ? (
          <p className="visit-muted">
            Consent confirmed at {new Date(consentAt).toLocaleString()}.
          </p>
        ) : (
          <p className="visit-muted">
            Recording cannot start until you confirm your doctor agreed.
          </p>
        )}

        {showClashToggle && onClashCheckChange ? (
          <details className="care-more">
          <summary>Options</summary>
          <label className="visit-checkbox-row" htmlFor={clashId}>
            <input
              id={clashId}
              type="checkbox"
              checked={clashCheckEnabled}
              disabled={disabled}
              onChange={(e) => onClashCheckChange(e.target.checked)}
            />
            <span>Check medicine clashes for this visit</span>
          </label>
          </details>
        ) : null}
      </div>
    </Card>
  );
}
