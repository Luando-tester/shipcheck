import type { StoredAssessmentRecord } from "../types/shipcheck.js";
import { MAX_STORED_ASSESSMENTS } from "../types/shipcheck.js";

const STORAGE_KEY = "shipcheck:assessments:v1";

export function loadAssessmentHistory(): StoredAssessmentRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StoredAssessmentRecord =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as StoredAssessmentRecord).id === "string" &&
          typeof (item as StoredAssessmentRecord).releaseInput === "string" &&
          Boolean((item as StoredAssessmentRecord).assessment),
      )
      .slice(0, MAX_STORED_ASSESSMENTS);
  } catch {
    return [];
  }
}

export function saveAssessmentHistory(records: readonly StoredAssessmentRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(records.slice(0, MAX_STORED_ASSESSMENTS)),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearAssessmentHistory(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
