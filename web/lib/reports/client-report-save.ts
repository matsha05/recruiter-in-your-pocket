import { attachStoredReportId, buildPdfExportRequest } from "./pdf-export";
import { clearAnonymousReportRecoveryMarker } from "./anonymous-report-recovery-client";
import { ClientActionError } from "../client-action-error";

type FetchLike = typeof fetch;
// A tab can switch accounts while a receipt claim is pending.
type PendingSaves = Map<string | undefined, Promise<any>>;
const inFlightSaves = new WeakMap<object, PendingSaves>();
const REPORT_SAVE_TIMEOUT_MS = 15_000;

export function needsReceiptValidatedSave(report: unknown) {
  if (!report || typeof report !== "object" || buildPdfExportRequest(report)) return false;
  const candidate = report as { report_receipt?: unknown; recovery_id?: unknown };
  return typeof candidate.recovery_id === "string" || typeof candidate.report_receipt === "string";
}

async function postReceiptValidatedReport(report: object, fetchImpl: FetchLike, expectedUserId?: string) {
  const recoveryId = typeof (report as { recovery_id?: unknown }).recovery_id === "string"
    ? (report as { recovery_id: string }).recovery_id
    : null;
  const response = await fetchImpl(recoveryId ? "/api/reports/recovery" : "/api/reports", {
    method: "POST",
    signal: AbortSignal.timeout(REPORT_SAVE_TIMEOUT_MS),
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(expectedUserId !== undefined && { "x-riyp-expected-user-id": expectedUserId }),
    },
    body: JSON.stringify(recoveryId ? { recovery_id: recoveryId } : { report }),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    if (
      recoveryId
      && (result.errorCode === "REPORT_RECEIPT_CONSUMED" || result.errorCode === "RECOVERED_REPORT_GONE")
    ) clearAnonymousReportRecoveryMarker(recoveryId);
    throw new ClientActionError(result.message, "We couldn’t save this report. Try again.");
  }
  const saved = attachStoredReportId(report, result.reportId);
  if (!buildPdfExportRequest(saved)) throw new ClientActionError(null, "We couldn’t confirm that this report was saved. Try again.");
  if (recoveryId) clearAnonymousReportRecoveryMarker(recoveryId);
  return saved;
}

export function saveReceiptValidatedReport(report: any, fetchImpl: FetchLike = fetch, expectedUserId?: string) {
  if (!needsReceiptValidatedSave(report)) return Promise.resolve(report);
  const saves: PendingSaves = inFlightSaves.get(report) ?? new Map();
  const existing = saves.get(expectedUserId);
  if (existing) return existing;
  const pending = postReceiptValidatedReport(report, fetchImpl, expectedUserId).finally(() => {
    saves.delete(expectedUserId);
    if (!saves.size) inFlightSaves.delete(report);
  });
  saves.set(expectedUserId, pending);
  inFlightSaves.set(report, saves);
  return pending;
}
