import React, { useEffect, useMemo, useState } from "react";
import type {
  AssessErrorPayload,
  AssessSuccessPayload,
  ReleaseSample,
  StoredAssessmentRecord,
} from "./types/shipcheck.js";
import {
  MAX_RELEASE_INPUT_CHARS,
  MAX_STORED_ASSESSMENTS,
  MIN_RELEASE_INPUT_CHARS,
} from "./types/shipcheck.js";
import { RELEASE_SAMPLES } from "./data/samples.js";
import {
  clearAssessmentHistory,
  loadAssessmentHistory,
  saveAssessmentHistory,
} from "./lib/historyStorage.js";
import { VerdictPanel } from "./components/VerdictPanel.js";

export function App(): React.ReactElement {
  const [releaseInput, setReleaseInput] = useState("");
  const [selectedSampleNotice, setSelectedSampleNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [history, setHistory] = useState<StoredAssessmentRecord[]>(() => loadAssessmentHistory());
  const [activeId, setActiveId] = useState<string | null>(() => {
    const initial = loadAssessmentHistory();
    return initial[0]?.id ?? null;
  });

  const activeRecord = useMemo(
    () => history.find((r) => r.id === activeId) ?? null,
    [history, activeId],
  );

  const checkedSet = useMemo(
    () => new Set(activeRecord?.checkedItemIds ?? []),
    [activeRecord],
  );

  useEffect(() => {
    saveAssessmentHistory(history);
  }, [history]);

  const charCount = releaseInput.trim().length;
  const canSubmit =
    charCount >= MIN_RELEASE_INPUT_CHARS && charCount <= MAX_RELEASE_INPUT_CHARS && !loading;

  const handleLoadSample = (sample: ReleaseSample): void => {
    setReleaseInput(sample.releaseNotes);
    setSelectedSampleNotice(`${sample.badgeLabel}: ${sample.title} (Sample input)`);
    setErrorMsg(null);
  };

  const handleAssess = async (): Promise<void> => {
    const trimmed = releaseInput.trim();
    if (trimmed.length < MIN_RELEASE_INPUT_CHARS) {
      setErrorMsg(
        `Enter at least ${MIN_RELEASE_INPUT_CHARS} characters of release notes before running ShipCheck.`,
      );
      return;
    }
    if (trimmed.length > MAX_RELEASE_INPUT_CHARS) {
      setErrorMsg(
        `Release notes exceed ${MAX_RELEASE_INPUT_CHARS.toLocaleString("en-US")} characters.`,
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const resp = await fetch("/api/assess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ releaseNotes: trimmed }),
      });

      let jsonData: AssessSuccessPayload | AssessErrorPayload | null = null;
      try {
        jsonData = (await resp.json()) as AssessSuccessPayload | AssessErrorPayload;
      } catch {
        jsonData = null;
      }

      if (!resp.ok || !jsonData || !jsonData.ok) {
        setErrorMsg(
          jsonData && !jsonData.ok && jsonData.error
            ? jsonData.error
            : "Assessment failed. Please check server configuration and try again.",
        );
        return;
      }

      const record: StoredAssessmentRecord = {
        id: `run-${Date.now()}`,
        assessedAt: jsonData.assessedAt,
        model: jsonData.model,
        releaseInput: trimmed,
        assessment: jsonData.assessment,
        checkedItemIds: [],
      };

      setHistory((prev) => [record, ...prev].slice(0, MAX_STORED_ASSESSMENTS));
      setActiveId(record.id);
    } catch {
      setErrorMsg("Could not reach /api/assess. Verify the backend server is running.");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleChecklistItem = (itemId: string): void => {
    if (!activeId) return;
    setHistory((prev) =>
      prev.map((rec) => {
        if (rec.id !== activeId) return rec;
        const next = new Set(rec.checkedItemIds);
        if (next.has(itemId)) {
          next.delete(itemId);
        } else {
          next.add(itemId);
        }
        return { ...rec, checkedItemIds: Array.from(next) };
      }),
    );
  };

  const handleClearHistory = (): void => {
    clearAssessmentHistory();
    setHistory([]);
    setActiveId(null);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">ShipCheck</h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Release Readiness Multi-Agent · Risk Agent · Test-Gap Agent · Rollback Agent · Orchestrator
            </p>
          </div>
          <span className="mono text-xs text-slate-500">Local browser history (max 6)</span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-4 py-6 flex-1 flex flex-col gap-6">
        {/* Input & Sample Selector */}
        <section className="rounded-xl bg-white border border-slate-300 p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="mono text-xs font-bold uppercase text-slate-600">
              Sample Releases (click to load — clearly marked as Sample)
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {RELEASE_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => handleLoadSample(sample)}
                className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                {sample.badgeLabel}: {sample.title}
              </button>
            ))}
          </div>

          {selectedSampleNotice && (
            <div className="rounded bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs text-amber-900">
              Loaded {selectedSampleNotice}. Edit freely or click Assess Release.
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <label htmlFor="release-notes-box" className="text-sm font-bold text-slate-900">
              PR Summary / Changelog / Release Notes
            </label>
            <span className="mono text-xs text-slate-500">
              {charCount.toLocaleString("en-US")} / {MAX_RELEASE_INPUT_CHARS.toLocaleString("en-US")} chars
            </span>
          </div>

          <textarea
            id="release-notes-box"
            rows={8}
            value={releaseInput}
            onChange={(e) => {
              setReleaseInput(e.target.value);
              if (selectedSampleNotice) setSelectedSampleNotice(null);
            }}
            placeholder="Paste PR summary, changelog entries, migration notes, or release details here..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50/60 p-3 text-sm text-slate-900 leading-relaxed resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Sent to server-side /api/assess (Gemini API). No mock verdicts.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setReleaseInput("");
                  setSelectedSampleNotice(null);
                  setErrorMsg(null);
                }}
                disabled={loading || releaseInput.length === 0}
                className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 cursor-pointer disabled:opacity-45"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => void handleAssess()}
                disabled={!canSubmit}
                className="rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-5 py-2 text-sm font-bold cursor-pointer disabled:opacity-45"
              >
                {loading ? "Assessing across 3 agents..." : "Assess Release"}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg bg-rose-50 border border-rose-300 px-3.5 py-2.5 text-sm text-rose-900"
            >
              {errorMsg}
            </div>
          )}
        </section>

        {/* Saved Local History Bar */}
        {history.length > 0 && (
          <section aria-label="Saved local assessments" className="rounded-xl bg-white border border-slate-200 p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="mono text-xs font-bold uppercase text-slate-600">
                Recent Assessments ({history.length}/{MAX_STORED_ASSESSMENTS})
              </span>
              <button
                type="button"
                onClick={handleClearHistory}
                className="mono text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                Clear history
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveId(item.id);
                    setReleaseInput(item.releaseInput);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs mono cursor-pointer ${
                    item.id === activeId
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  {item.assessment.verdict} · {item.assessment.releaseTitle}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Assessment Output */}
        {activeRecord && (
          <VerdictPanel
            assessment={activeRecord.assessment}
            model={activeRecord.model}
            assessedAt={activeRecord.assessedAt}
            checkedIds={checkedSet}
            onToggleCheck={handleToggleChecklistItem}
          />
        )}
      </main>
    </div>
  );
}

export default App;
