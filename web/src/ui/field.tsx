import type { ReactNode } from "react";
import { DEMO_LONG_TEXT_MAX, DEMO_SHORT_TEXT_MAX, demoLimitMessage } from "./limits";
import "./field-limit.css";

/** A quiet line that appears once a text box is full. */
export function LimitNote({ length, max }: { length: number; max: number }) {
  if (length < max) return null;
  return (
    <span className="field-limit" role="status">
      {demoLimitMessage(max)}
    </span>
  );
}

export function TextField({
  id,
  label,
  value,
  onChange,
  multiline = false,
  type = "text",
  maxLength,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  type?: "text" | "date";
  maxLength?: number;
  placeholder?: string;
}) {
  const limit =
    type === "date" ? undefined : (maxLength ?? (multiline ? DEMO_LONG_TEXT_MAX : DEMO_SHORT_TEXT_MAX));
  const shared = {
    id,
    value,
    maxLength: limit,
    ...(placeholder ? { placeholder } : {}),
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...shared} rows={4} /> : <input {...shared} type={type} />}
      {limit === undefined ? null : <LimitNote length={value.length} max={limit} />}
    </div>
  );
}

export function Choice({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="choice" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export function RadioChoice({
  name,
  value,
  current,
  label,
  onChange,
}: {
  name: string;
  value: string;
  current: string;
  label: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="choice">
      <input
        type="radio"
        name={name}
        value={value}
        checked={current === value}
        onChange={() => onChange(value)}
      />
      {label}
    </label>
  );
}

export function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="checks">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}
