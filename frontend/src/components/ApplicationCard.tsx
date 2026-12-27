import { useDraggable } from "@dnd-kit/core";
import { useId } from "react";

import type { Application, ApplicationStage, StageInfo } from "../api/types";
import { formatDate } from "../utils/format";
import { stageStyle } from "../utils/stages";
import styles from "./ApplicationCard.module.css";
import { SourceLogo } from "./SourceLogo";

interface ApplicationCardProps {
  application: Application;
  stages: StageInfo[];
  onMove?: (stage: ApplicationStage) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** The copy shown under the pointer while dragging: no controls. */
  overlay?: boolean;
}

/**
 * One tracked job: the drag handle, logo and company, the title (linking to
 * the listing), its dates, and a stage menu with Edit and Delete. Dragging
 * starts only from the handle, so the menu and links work as usual; the
 * handle also moves the card with the keyboard (Space, arrows, Space).
 */
export function ApplicationCard({ application, stages, onMove, onEdit, onDelete, overlay = false }: ApplicationCardProps) {
  const stageId = useId();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: application.id,
    disabled: overlay,
  });
  const label = (key: ApplicationStage) => stages.find((stage) => stage.key === key)?.label ?? key;

  return (
    <article
      ref={overlay ? undefined : setNodeRef}
      className={`${styles.card} ${isDragging ? styles.dragging : ""} ${overlay ? styles.overlay : ""}`}
      style={stageStyle(application.stage)}
    >
      <div className={styles.top}>
        <button
          type="button"
          className={styles.handle}
          aria-label={`Move ${application.title} at ${application.company}`}
          {...listeners}
          {...attributes}
        >
          ⠿
        </button>
        <SourceLogo name={application.source} company={application.company} size="small" />
        <span className={styles.company}>{application.company}</span>
      </div>

      <p className={styles.title}>
        {application.url ? (
          <a href={application.url} target="_blank" rel="noreferrer">
            {application.title}
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : (
          application.title
        )}
      </p>

      <p className={styles.dates}>{dateLine(application, label)}</p>

      {!overlay && (
        <div className={styles.controls}>
          <label htmlFor={stageId} className="visually-hidden">Stage</label>
          <select
            id={stageId}
            className={styles.stage}
            value={application.stage}
            onChange={(event) => onMove?.(event.target.value as ApplicationStage)}
          >
            {stages.map((stage) => (
              <option key={stage.key} value={stage.key}>{stage.label}</option>
            ))}
          </select>
          <button type="button" className={styles.link} onClick={onEdit}>Edit</button>
          <button type="button" className={styles.link} onClick={onDelete}>Delete</button>
        </div>
      )}
    </article>
  );
}

/** "Saved 2 Dec 2026", or "Applied 3 Dec 2026 · Interviewing since 10 Dec 2026". */
function dateLine(application: Application, label: (key: ApplicationStage) => string): string {
  const since = application.history[application.history.length - 1]?.at ?? application.created_at;
  if (application.stage === "saved") return `Saved ${formatDate(since)}`;
  const parts: string[] = [];
  if (application.applied_on) parts.push(`Applied ${formatDate(`${application.applied_on}T12:00:00`)}`);
  if (application.stage !== "applied") parts.push(`${label(application.stage)} since ${formatDate(since)}`);
  return parts.join(" · ");
}