export type VerdictDecision = "GO" | "GO WITH CAUTION" | "NO-GO";

export type SpecialistRole = "risk" | "test_gap" | "rollback";

export type SpecialistReport = {
  role: SpecialistRole;
  agentName: string;
  riskSummary: string;
  evidence: readonly string[];
  recommendation: string;
};

export type PreShipCheckItem = {
  id: string;
  priority: "P0" | "P1" | "P2";
  ownerAgent: string;
  action: string;
};

export type ReadinessAssessment = {
  releaseTitle: string;
  verdict: VerdictDecision;
  confidence: number;
  rationale: string;
  supportingEvidence: readonly string[];
  blockingEvidence: readonly string[];
  agentReports: {
    risk: SpecialistReport;
    testGap: SpecialistReport;
    rollback: SpecialistReport;
  };
  checklist: readonly PreShipCheckItem[];
};

export type AssessSuccessPayload = {
  ok: true;
  model: string;
  assessedAt: string;
  assessment: ReadinessAssessment;
};

export type AssessErrorPayload = {
  ok: false;
  error: string;
};

export type ReleaseSample = {
  id: string;
  badgeLabel: string;
  title: string;
  scenarioType: "low_risk_bugfix" | "high_risk_db_migration" | "large_feature";
  releaseNotes: string;
};

export type StoredAssessmentRecord = {
  id: string;
  assessedAt: string;
  model: string;
  releaseInput: string;
  assessment: ReadinessAssessment;
  checkedItemIds: readonly string[];
};

export const MAX_STORED_ASSESSMENTS = 6;
export const MIN_RELEASE_INPUT_CHARS = 40;
export const MAX_RELEASE_INPUT_CHARS = 20_000;
