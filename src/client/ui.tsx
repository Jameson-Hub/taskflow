import { useCallback, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import {
  checklistProgress,
  DAY_MS,
  isoDate,
  MAX_CHECKLIST,
  MAX_CHECKLIST_TEXT,
  MAX_LABEL_LENGTH,
  MAX_LABELS,
  normalizeLabel,
  type ChecklistItem,
  type SharedTask,
} from "../shared/domain";

/** Runs an async action, keeping its error message for display. */
export function useAction() {
  const [error, setError] = useState("");
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  return { error, setError, run };
}

export function ErrorText({ error, onDismiss }: { error: string; onDismiss?: () => void }) {
  if (!error) return null;
  return (
    <p className="error" role="alert" onClick={onDismiss}>
      {error}
    </p>
  );
}

/** A link to hand on: shown read-only, selected on focus, with a Copy button. Key it by the value to reset "Copied". */
export function CopyField({ label, value }: { label: string; value: string }) {
  const { error, run } = useAction();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    });
  return (
    <>
      <div className="copy-field">
        <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
        <button onClick={copy}>{copied ? "Copied" : "Copy"}</button>
      </div>
      <ErrorText error={error} />
    </>
  );
}

/** What a card shows, on the board and on a share link. The board wraps it in its button; `children` go in the footer. */
/** `showKey` is off on the public share board, which shouldn't reveal task ids. */
export function CardFace({ task, showKey = true, children }: { task: SharedTask; showKey?: boolean; children?: ReactNode }) {
  const due = task.due_date && task.status !== "done" ? dueLabel(task.due_date) : null;
  return (
    <>
      <span className="card-title">{task.title}</span>
      {task.labels.length > 0 && (
        <span className="card-labels">
          {task.labels.map((l) => (
            <LabelChip key={l} name={l} />
          ))}
        </span>
      )}
      <span className="card-meta">
        {showKey && <span className="issue-key">TF-{task.id}</span>}
        <PriorityIcon priority={task.priority} />
        {due && <span className={`due ${due.tone}`}>{due.text}</span>}
        {task.checklist.length > 0 && (
          <span className="muted" title="Checklist">
            ☑ {checklistProgress(task.checklist)}
          </span>
        )}
        {children}
        <span className={task.assignee ? "avatar" : "avatar unassigned"} title={task.assignee?.name ?? "Unassigned"}>
          {task.assignee ? initials(task.assignee.name) : "–"}
        </span>
      </span>
    </>
  );
}

/** Jira-style priority: two chevrons up for high, a bar for medium, a chevron down for low. */
const PRIORITY_PATH: Record<SharedTask["priority"], string> = {
  high: "M4 11l4-4 4 4M4 7l4-4 4 4",
  medium: "M3 6h10M3 10h10",
  low: "M4 6l4 4 4-4",
};

function PriorityIcon({ priority }: { priority: SharedTask["priority"] }) {
  return (
    <span className={`priority priority-${priority}`} title={`${priority} priority`}>
      <svg viewBox="0 0 16 16" width={16} height={16} aria-hidden="true">
        <path d={PRIORITY_PATH[priority]} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">{priority} priority</span>
    </span>
  );
}

export function Options({ labels }: { labels: Record<string, string> }) {
  return Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** The app's routes live in the hash: `#page?key=value`, e.g. `#board?assignee=4&label=bug` or `#board?task=12`. */
export function parseHash() {
  const [page = "", query = ""] = location.hash.slice(1).split("?");
  return { page, params: new URLSearchParams(query) };
}

export const boardLink = (params: Record<string, string | number>) =>
  `#board?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;

/** Today on the viewer's own calendar; due dates and "overdue" are measured against this. */
export const localToday = () => isoDate(Date.now() - new Date().getTimezoneOffset() * 60_000);

/** Due labels say "Due in Nd" instead of the date this close to the deadline. */
const CARD_SOON_DAYS = 2;

// Due dates are calendar days, so compare against the viewer's local date, not UTC's.
export function dueLabel(date: string) {
  const days = Math.round((Date.parse(date) - Date.parse(localToday())) / DAY_MS);
  if (days < 0) return { text: `${-days}d overdue`, tone: "late" };
  if (days === 0) return { text: "Due today", tone: "soon" };
  if (days <= CARD_SOON_DAYS) return { text: `Due in ${days}d`, tone: "soon" };
  return { text: shortDate(date), tone: "" };
}

/** A stored YYYY-MM-DD day as local midnight, so it formats as that same calendar day. */
export const dayOf = (iso: string) => new Date(iso + "T00:00");
export const shortDate = (iso: string) => dayOf(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
export const longDate = (iso: string) => dayOf(iso).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

/** D1's datetime('now') is UTC without a zone suffix. */
export const formatTimestamp = (sqlite: string) => new Date(sqlite + "Z").toLocaleString();

/** A stable colour per label, so "bug" looks the same on every card without storing colours. */
// FNV-1a spreads similar names well; 12 hues 30° apart stay easy to tell apart.
const labelHue = (name: string) => {
  let hash = 2166136261;
  for (const ch of name) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (hash % 12) * 30;
};

export function LabelChip({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <span className="label-chip" style={{ "--hue": labelHue(name) } as CSSProperties}>
      {name}
      {onRemove && (
        <button type="button" aria-label={`Remove label ${name}`} onClick={onRemove}>
          ×
        </button>
      )}
    </span>
  );
}

/** Type a label and press Enter or comma; known labels are suggested. Read-only shows just the chips. */
export function LabelInput({
  value,
  known,
  onChange,
  readOnly = false,
}: {
  value: string[];
  known: string[];
  onChange: (labels: string[]) => void;
  readOnly?: boolean;
}) {
  const [text, setText] = useState("");

  function add() {
    const label = normalizeLabel(text);
    if (label && !value.includes(label) && value.length < MAX_LABELS) onChange([...value, label]);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  if (readOnly) {
    return (
      <div className="label-input read-only">
        {value.length ? value.map((label) => <LabelChip key={label} name={label} />) : <span className="muted">None</span>}
      </div>
    );
  }

  return (
    <div className="label-input">
      {value.map((label) => (
        <LabelChip key={label} name={label} onRemove={() => onChange(value.filter((l) => l !== label))} />
      ))}
      {value.length < MAX_LABELS && (
        <input
          id="label-input"
          list="known-labels"
          aria-label="Add a label"
          placeholder={value.length ? "" : "Add a label…"}
          maxLength={MAX_LABEL_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={add}
        />
      )}
      <datalist id="known-labels">
        {known
          .filter((l) => !value.includes(l))
          .map((l) => (
            <option key={l} value={l} />
          ))}
      </datalist>
    </div>
  );
}

/** Tick, remove, and add items (Enter). Changes save with the task. Read-only shows the items and ticks only. */
export function Checklist({
  items,
  onChange,
  readOnly = false,
}: {
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
  readOnly?: boolean;
}) {
  const [text, setText] = useState("");
  const update = (index: number, change: Partial<ChecklistItem>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...change } : item)));

  function add() {
    if (text.trim() && items.length < MAX_CHECKLIST) onChange([...items, { text: text.trim(), done: false }]);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault(); // never submits the task form
    add();
  }

  return (
    <fieldset className="checklist">
      <legend>Checklist {items.length > 0 && checklistProgress(items)}</legend>
      <ul>
        {items.map((item, i) => (
          <li key={i}>
            <label className="check">
              <input type="checkbox" checked={item.done} onChange={(e) => update(i, { done: e.target.checked })} />
              <span className={item.done ? "done" : ""}>{item.text}</span>
            </label>
            {!readOnly && (
              <button
                type="button"
                className="ghost small"
                aria-label={`Remove "${item.text}"`}
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {readOnly && items.length === 0 && <span className="muted">None</span>}
      {!readOnly && items.length < MAX_CHECKLIST && (
        <input
          aria-label="Add a checklist item"
          placeholder="Add an item…"
          maxLength={MAX_CHECKLIST_TEXT}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={add} // so text typed without Enter isn't lost on Save
        />
      )}
    </fieldset>
  );
}
