import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router-dom";

import { ApiError } from "../api/client";
import { queryKeys, useAddApplication, useApplications } from "../api/queries";
import type { Application, Job } from "../api/types";
import { formatDate, formatList, formatWorkModes } from "../utils/format";
import styles from "./JobList.module.css";
import { SourceLogo } from "./SourceLogo";

interface JobListProps {
  jobs: Job[];
  /** Show a company chip (logo and name) above each title, for lists mixing
   *  several companies. */
  showCompany?: boolean;
  /** Show a Track button on each card (default true). */
  trackable?: boolean;
}

/**
 * One glass card per job: title, locations and work mode on the left, the
 * dates and the Track button on the right. The title links to the company's
 * own posting (in a new tab), and its link stretches over the whole card,
 * so clicking anywhere opens it; the Track button sits above that layer.
 */
export function JobList({ jobs, showCompany = false, trackable = true }: JobListProps) {
  const isTracked = useTrackedJobs();

  return (
    <ul className={styles.list}>
      {jobs.map((job) => (
        // IDs are only unique within a source, so the key includes it.
        <li key={`${job.source}:${job.id}`}>
          <div className={styles.card}>
            <span className={styles.summary}>
              {showCompany && (
                <span className={styles.company}>
                  <SourceLogo name={job.source} company={job.company} size="small" />
                  <span>{job.company}</span>
                </span>
              )}
              <a href={job.url} target="_blank" rel="noreferrer" className={styles.title}>
                {job.title}
                <span className="visually-hidden"> (opens the posting in a new tab)</span>
              </a>
              {job.locations.length > 0 && (
                <span className={styles.meta}>{formatList(job.locations)}</span>
              )}
              {job.work_modes.length > 0 && (
                <span className={styles.meta}>Mode: {formatWorkModes(job.work_modes)}</span>
              )}
            </span>
            <span className={styles.aside}>
              <JobDates job={job} />
              {trackable && <TrackButton job={job} tracked={isTracked(job)} />}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Adds the job to Saved on the Applications board, or, once it's tracked,
 * links to the board. "Already tracked" from the server (e.g. tracked in
 * another tab) just refreshes the board, which turns this into "Tracked".
 */
function TrackButton({ job, tracked }: { job: Job; tracked: boolean }) {
  const queryClient = useQueryClient();
  const add = useAddApplication();

  if (tracked || add.isSuccess) {
    return (
      <Link to="/applications" className={`${styles.track} ${styles.tracked}`}>
        ✓ Tracked
      </Link>
    );
  }

  const alreadyTracked = (error: unknown) => error instanceof ApiError && error.code === "already_tracked";
  const failed = add.isError && !alreadyTracked(add.error);

  const track = () =>
    add.mutate(
      {
        company: job.company,
        source: job.source,
        title: job.title,
        url: job.url,
        stage: "saved",
        job_source: job.source,
        job_id: job.id,
      },
      {
        onError: (error) => {
          if (alreadyTracked(error)) void queryClient.invalidateQueries({ queryKey: queryKeys.applications });
        },
      },
    );

  return (
    <button
      type="button"
      className={styles.track}
      disabled={add.isPending}
      onClick={track}
      aria-label={`Track ${job.title} at ${job.company}`}
    >
      {add.isPending ? "Tracking…" : failed ? "Retry track" : "Track"}
    </button>
  );
}

/** A check for whether a job is already on the board: tracked from this
 *  job before, or tracked with the same URL. */
function useTrackedJobs(): (job: Job) => boolean {
  const applications = useApplications().data?.applications;
  const keys = useMemo(() => trackedKeys(applications ?? []), [applications]);
  return (job) => keys.has(`job:${job.source}:${job.id}`) || keys.has(`url:${normalUrl(job.url)}`);
}

function trackedKeys(applications: Application[]): Set<string> {
  const keys = new Set<string>();
  for (const item of applications) {
    if (item.job_source && item.job_id) keys.add(`job:${item.job_source}:${item.job_id}`);
    if (item.url) keys.add(`url:${normalUrl(item.url)}`);
  }
  return keys;
}

/** The same URL comparison as the backend: case-insensitive scheme and
 *  host, no trailing slash, no #fragment. */
function normalUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** True if two ISO 8601 times are the same moment, even when written with
 *  different zone offsets. Unreadable times fall back to comparing the text. */
function sameMoment(a: string, b: string): boolean {
  const timeA = new Date(a).getTime();
  const timeB = new Date(b).getTime();
  if (Number.isNaN(timeA) || Number.isNaN(timeB)) return a === b;
  return timeA === timeB;
}

/** "Updated" above "Posted". Updated is shown whenever it differs from the
 *  posted time (a job never changed since posting has the two equal).
 *  Renders nothing if neither date is known. */
function JobDates({ job }: { job: Job }) {
  const { posted_at: posted, updated_at: updated } = job;
  const showUpdated = updated != null && (posted == null || !sameMoment(updated, posted));

  if (posted == null && !showUpdated) return null;

  return (
    <span className={styles.dates}>
      {showUpdated && <DateLine label="Updated" iso={updated} />}
      {posted != null && <DateLine label="Posted" iso={posted} />}
    </span>
  );
}

function DateLine({ label, iso }: { label: string; iso: string }) {
  return (
    <span>
      <span className={styles.label}>{label}</span>{" "}
      <time dateTime={iso}>{formatDate(iso)}</time>
    </span>
  );
}