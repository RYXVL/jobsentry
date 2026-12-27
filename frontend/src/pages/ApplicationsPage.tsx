import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import {
  useApplications,
  useClearApplications,
  useDeleteApplication,
  useSources,
  useUpdateApplication,
} from "../api/queries";
import type { Application, ApplicationStage, StageInfo } from "../api/types";
import { ApplicationCard } from "../components/ApplicationCard";
import { ApplicationForm } from "../components/ApplicationForm";
import { Button } from "../components/Button";
import { PageHeader } from "../components/PageHeader";
import { ErrorNotice, StatusMessage } from "../components/StatusMessage";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { stageStyle } from "../utils/stages";
import styles from "./ApplicationsPage.module.css";

/**
 * /applications: the application tracker, drawn as a pipeline. One panel
 * holds every stage: chevron headers joined left to right across the top,
 * a lane of cards under each. Cards move by dragging (mouse, touch, or
 * keyboard via each card's handle) or with the stage menu on each card.
 * Withdrawn and No response join the end of the pipeline with the archive.
 */
export function ApplicationsPage() {
  useDocumentTitle("Applications");
  const list = useApplications();
  const sources = useSources();
  const update = useUpdateApplication();
  const remove = useDeleteApplication();
  const clear = useClearApplications();

  const [showArchive, setShowArchive] = useState(false);
  const [editing, setEditing] = useState<Application | "new" | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const applications = list.data?.applications ?? [];
  const byStage = useMemo(() => {
    const groups = new Map<ApplicationStage, Application[]>();
    for (const item of applications) {
      groups.set(item.stage, [...(groups.get(item.stage) ?? []), item]);
    }
    return groups;
  }, [applications]);

  const move = (item: Application, stage: ApplicationStage) => {
    if (item.stage !== stage) update.mutate({ id: item.id, changes: { stage } });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggingId(null);
    const item = applications.find((candidate) => candidate.id === active.id);
    if (item && over) move(item, over.id as ApplicationStage);
  };

  const deleteOne = (item: Application) => {
    if (window.confirm(`Delete "${item.title}" at ${item.company}? This can't be undone.`)) {
      remove.mutate(item.id);
    }
  };

  const clearAll = () => {
    const count = applications.length;
    if (window.confirm(`Delete all ${count} tracked ${count === 1 ? "job" : "jobs"}? This can't be undone.`)) {
      clear.mutate();
    }
  };

  const stages = list.data?.stages ?? [];
  const archivedCount = stages
    .filter((stage) => stage.archived)
    .reduce((total, stage) => total + (byStage.get(stage.key)?.length ?? 0), 0);
  const visibleStages = stages.filter((stage) => showArchive || !stage.archived);
  const dragging = applications.find((item) => item.id === draggingId);

  const actions = (
    <div className={styles.actions}>
      <Button onClick={() => setEditing("new")}>Add job</Button>
      <Button onClick={() => setShowArchive((value) => !value)}>
        {showArchive ? "Hide archive" : `Show archive (${archivedCount})`}
      </Button>
      <Button busy={clear.isPending} disabled={applications.length === 0 || clear.isPending} onClick={clearAll}>
        {clear.isPending ? "Clearing…" : "Clear all"}
      </Button>
    </div>
  );

  return (
    <>
      <PageHeader
        back={{ to: "/command-center", label: "Command center" }}
        title="Applications"
        intro="Track every job you're applying to. Drag a card, or use its stage menu, to move it."
        actions={list.isSuccess ? actions : undefined}
      />

      {update.isError && <div className={styles.notice}><ErrorNotice error={update.error} /></div>}
      {remove.isError && <div className={styles.notice}><ErrorNotice error={remove.error} /></div>}
      {clear.isError && <div className={styles.notice}><ErrorNotice error={clear.error} /></div>}

      {list.isPending ? (
        <StatusMessage>Loading…</StatusMessage>
      ) : list.isError ? (
        <ErrorNotice error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={({ active }) => setDraggingId(String(active.id))}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDraggingId(null)}
        >
          <div className={styles.board} style={{ "--columns": visibleStages.length } as CSSProperties}>
            {visibleStages.map((stage) => {
              const items = byStage.get(stage.key) ?? [];
              return (
                <StageColumn key={stage.key} stage={stage} count={items.length}>
                  {items.map((item) => (
                    <li key={item.id}>
                      <ApplicationCard
                        application={item}
                        stages={stages}
                        onMove={(next) => move(item, next)}
                        onEdit={() => setEditing(item)}
                        onDelete={() => deleteOne(item)}
                      />
                    </li>
                  ))}
                </StageColumn>
              );
            })}
          </div>
          {/* Rendered into <body>: the copy under the pointer uses fixed
              positioning, and the page's fade-in animation would otherwise
              make it position relative to the page column, offsetting it
              from the cursor. */}
          {createPortal(
            <DragOverlay>
              {dragging ? <ApplicationCard application={dragging} stages={stages} overlay /> : null}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      {editing && list.data && (
        <ApplicationForm
          initial={editing === "new" ? undefined : editing}
          stages={list.data.stages}
          sources={sources.data ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** One stage: its chevron in the pipeline (colour, name, count) and its
 *  lane of cards, which is the drop target. */
function StageColumn({ stage, count, children }: { stage: StageInfo; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.key });
  return (
    <section
      ref={setNodeRef}
      className={`${styles.column} ${isOver ? styles.over : ""}`}
      style={stageStyle(stage.key)}
      aria-label={`${stage.label}: ${count} ${count === 1 ? "job" : "jobs"}`}
    >
      <h2 className={styles.stage}>
        <span className={styles.dot} aria-hidden="true" />
        <span className={styles.stageName}>{stage.label}</span>
        <span className={styles.count}>{count}</span>
      </h2>
      <div className={styles.lane}>
        {count === 0 ? <p className={styles.empty}>Drop a job here</p> : <ul className={styles.cards}>{children}</ul>}
      </div>
    </section>
  );
}