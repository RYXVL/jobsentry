import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { useAddApplication, useUpdateApplication } from "../api/queries";
import type { Application, ApplicationStage, Source, StageInfo } from "../api/types";
import { localDateString } from "../utils/dates";
import styles from "./ApplicationForm.module.css";
import { Button } from "./Button";
import fieldStyles from "./Field.module.css";
import { SourceLogo } from "./SourceLogo";
import { ErrorNotice } from "./StatusMessage";

interface ApplicationFormProps {
  /** The tracked job being edited; absent when adding. */
  initial?: Application;
  stages: StageInfo[];
  /** Companies to suggest; picking one links its logo. */
  sources: Source[];
  onClose: () => void;
}

/** Add or edit a tracked job, in a modal dialog. */
export function ApplicationForm({ initial, stages, sources, onClose }: ApplicationFormProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = { title: useId(), url: useId(), stage: useId(), date: useId(), company: useId() };
  const [company, setCompany] = useState(initial?.company ?? "");
  const [source, setSource] = useState<string | null>(initial?.source ?? null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [stage, setStage] = useState<ApplicationStage>(initial?.stage ?? "saved");
  const [appliedOn, setAppliedOn] = useState(initial?.applied_on ?? "");

  const add = useAddApplication();
  const update = useUpdateApplication();
  const saving = add.isPending || update.isPending;
  const error = add.error ?? update.error;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const changeStage = (next: ApplicationStage) => {
    setStage(next);
    // From Applied onwards there's an applied date: today, unless already set.
    if (next !== "saved" && !appliedOn) setAppliedOn(localDateString(new Date()));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const fields = {
      company: company.trim(),
      source,
      title: title.trim(),
      url: url.trim() || null,
      stage,
      applied_on: stage === "saved" ? initial?.applied_on ?? null : appliedOn || null,
    };
    try {
      if (initial) await update.mutateAsync({ id: initial.id, changes: fields });
      else await add.mutateAsync(fields);
      onClose();
    } catch {
      // Shown below the form.
    }
  };

  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby={`${ids.title}-heading`}>
      <form className={styles.form} onSubmit={submit}>
        <h2 id={`${ids.title}-heading`} className={styles.heading}>
          {initial ? "Edit tracked job" : "Track a job"}
        </h2>

        <CompanyField
          id={ids.company}
          value={company}
          source={source}
          sources={sources}
          onChange={(nextCompany, nextSource) => { setCompany(nextCompany); setSource(nextSource); }}
        />

        <div className={fieldStyles.field}>
          <label htmlFor={ids.title} className={fieldStyles.label}>Job title</label>
          <input id={ids.title} className={fieldStyles.control} value={title} required
            onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Software Engineer" />
        </div>

        <div className={fieldStyles.field}>
          <label htmlFor={ids.url} className={fieldStyles.label}>Job listing URL (optional)</label>
          <input id={ids.url} type="url" className={fieldStyles.control} value={url}
            onChange={(event) => setUrl(event.target.value)} placeholder="https://…" />
        </div>

        <div className={styles.row}>
          <div className={fieldStyles.field}>
            <label htmlFor={ids.stage} className={fieldStyles.label}>Stage</label>
            <select id={ids.stage} className={`${fieldStyles.control} ${fieldStyles.dropdown}`}
              value={stage} onChange={(event) => changeStage(event.target.value as ApplicationStage)}>
              {stages.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </div>
          {stage !== "saved" && (
            <div className={fieldStyles.field}>
              <label htmlFor={ids.date} className={fieldStyles.label}>Date applied</label>
              <input id={ids.date} type="date" className={fieldStyles.control} value={appliedOn}
                max={localDateString(new Date())} onChange={(event) => setAppliedOn(event.target.value)} />
            </div>
          )}
        </div>

        {error && <ErrorNotice error={error} />}

        <div className={styles.buttons}>
          <Button type="submit" busy={saving} disabled={saving || !company.trim() || !title.trim()}>
            {saving ? "Saving…" : initial ? "Save changes" : "Track job"}
          </Button>
          <Button onClick={() => dialog.current?.close()} disabled={saving}>Cancel</Button>
        </div>
      </form>
    </dialog>
  );
}

interface CompanyFieldProps {
  id: string;
  value: string;
  source: string | null;
  sources: Source[];
  onChange: (company: string, source: string | null) => void;
}

/**
 * A company box with suggestions from your sources. Picking a suggestion,
 * or typing a source's exact company name, links that source (for its logo);
 * any other name is kept as typed and shows initials.
 */
function CompanyField({ id, value, source, sources, onChange }: CompanyFieldProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = `${id}-suggestions`;

  const query = value.trim().toLowerCase();
  const matches = sources
    .filter((option) => !query || option.company.toLowerCase().includes(query))
    .slice(0, 8);

  const type = (text: string) => {
    const exact = sources.find((option) => option.company.toLowerCase() === text.trim().toLowerCase());
    onChange(text, exact?.name ?? null);
    setOpen(true);
    setActive(-1);
  };

  const pick = (option: Source) => {
    onChange(option.company, option.name);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && matches[active]) {
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault(); // close the list, not the dialog
      setOpen(false);
    }
  };

  const linked = sources.find((option) => option.name === source);

  return (
    <div className={`${fieldStyles.field} ${styles.combo}`}>
      <label htmlFor={id} className={fieldStyles.label}>Company</label>
      <input
        id={id}
        className={fieldStyles.control}
        value={value}
        required
        autoComplete="off"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        onChange={(event) => type(event.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="Start typing, or pick a company"
      />
      {open && matches.length > 0 && (
        <ul id={listId} role="listbox" className={styles.suggestions}>
          {matches.map((option, index) => (
            <li
              key={option.name}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`${styles.suggestion} ${index === active ? styles.activeSuggestion : ""}`}
              // mousedown, not click, so the input doesn't lose focus first
              onMouseDown={(event) => { event.preventDefault(); pick(option); }}
            >
              <SourceLogo name={option.name} company={option.company} size="small" />
              {option.company}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.hint}>
        {linked ? `Linked to ${linked.company}, so its logo is shown.` : "Not one of your sources: the card shows initials."}
      </p>
    </div>
  );
}