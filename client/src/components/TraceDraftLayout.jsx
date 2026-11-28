import React, { useId, useState } from "react";
import Card from "./Card.jsx";
import "./TraceDraftLayout.css";

const STEPS = [
  { key: "story", label: "Photo & story", hint: "Add a photo and tell it" },
  { key: "place", label: "Place & time", hint: "Where did you see it?" },
  { key: "review", label: "Review & submit", hint: "Check your details" },
];

export default function TraceDraftLayout({ activeStep, onSelect, editing, children }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <div className={`trace-draft-layout${editing ? " trace-draft-layout--editing" : ""}`}>
      {!editing && (
        <nav className={`trace-draft-steps${open ? " is-open" : ""}`} aria-label="New trace steps">
          <button
            type="button"
            className="trace-draft-steps__toggle"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((value) => !value)}
          >
            Jump to section
          </button>
          <ol id={listId}>
            {STEPS.map((step, index) => (
              <li key={step.key}>
                <button
                  type="button"
                  aria-current={activeStep === step.key ? "step" : undefined}
                  onClick={() => {
                    setOpen(false);
                    onSelect(step.key);
                  }}
                >
                  <span className="trace-draft-steps__number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="trace-draft-steps__copy">
                    {step.label}
                    <small>{step.hint}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <Card className="trace-draft-panel">{children}</Card>
    </div>
  );
}

const REQUIRED = { submit: "Required to submit", save: "Required to save" };

// "Required to submit" / "Required to save" marker. Fields point to it with aria-describedby, so the label text stays the field name.
export function RequiredTag({ id, kind }) {
  return (
    <span id={id} className={`req-tag req-tag--${kind}`}>
      {REQUIRED[kind]}
    </span>
  );
}

// Label plus its requirement marker, the same on every step. The marker id is `${htmlFor}-req`.
export function FieldHead({ htmlFor, label, kind, style }) {
  return (
    <div className="field-head" style={style}>
      <label className="lbl" htmlFor={htmlFor}>
        {label}
      </label>
      <RequiredTag id={`${htmlFor}-req`} kind={kind} />
    </div>
  );
}

// Live list of what is still missing to submit, e.g. "Photo ✓ · Title ✓ · Description · Location". `items` are [label, done].
export function TraceDraftChecklist({ items }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics from lists styled without bullets; role="list" restores them
    <ul className="trace-draft-checklist" role="list" aria-label="Submission checklist">
      {items.map(([label, done]) => (
        <li key={label} className={done ? "is-done" : ""}>
          {label}
          {done && <span aria-hidden="true"> ✓</span>}
          <span className="sr-only">{done ? ", done" : ", still needed"}</span>
        </li>
      ))}
    </ul>
  );
}

export function TraceDraftSection({ step, onActivate, active = true, children }) {
  const index = STEPS.findIndex((item) => item.key === step);
  const title = STEPS[index].label;
  return (
    <section
      className={`trace-draft-section${active ? "" : " is-inactive"}`}
      id={`trace-step-${step}`}
      tabIndex={-1}
      aria-label={step === "review" ? "Review submission" : title}
      onFocus={() => onActivate(step)}
    >
      <h3 className="trace-draft-section__heading">
        Step {index + 1} · {title}
      </h3>
      {children}
    </section>
  );
}

export function TraceDraftSummary({ fields, categories, photo }) {
  const entries = [
    ["Category", "save", categories.find((category) => category.id === fields.category_id)?.name || "Not selected"],
    ["Title", "submit", fields.title || "Not written"],
    ["Location", "submit", fields.location_name || "Not set"],
    ["Description", "submit", fields.description || "Not written"],
    ["Photo", "submit", photo?.name || "Not selected"],
  ];
  return (
    <dl className="trace-draft-summary">
      {entries.map(([label, kind, value]) => (
        <div key={label}>
          <dt>
            {label}
            <RequiredTag kind={kind} />
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
