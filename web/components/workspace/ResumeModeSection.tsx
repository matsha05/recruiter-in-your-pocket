import type { ResumeFileSelectionOptions } from "./hooks/useResumeReview";
import type { CheckoutAnswerRecovery } from "./hooks/useCheckoutReportRestoration";
import type { ResumeOnFileState } from "./hooks/useResumeOnFile";
import type { AuthUser } from "@/components/providers/AuthProvider";
import { reportEntry } from "@/lib/marketing/report-entry";
import type { LoadedJobContext } from "@/components/workspace/hooks/useJobContextFromExtension";
import InputPanel, { type ReviewAccountCheck } from "@/components/workspace/InputPanel";
import ReportPanel from "@/components/workspace/ReportPanel";
import AnalysisScanning from "@/components/workspace/AnalysisScanning";
import type { StoredLineAnswersByFix } from "@/lib/reports/line-answers";
import type { ReportData } from "@/components/workspace/report/ReportTypes";
import { hasEffectiveJobDescriptionValue } from "@/lib/security/effectiveJobDescription";
import type { GenerationStage } from "@/lib/generation-stage";
import type { AskFirstAnswers, AskFirstQuestion } from "@/lib/reports/ask-first";
import { AskFirst } from "@/components/workspace/report/AskFirst";

type ResumeModeSectionProps = {
  report: any | null;
  storedLineAnswers?: StoredLineAnswersByFix | null;
  answerRecovery?: CheckoutAnswerRecovery;
  isLoading: boolean;
  isStreaming: boolean;
  resumeText: string;
  jobDescription: string;
  onResumeTextChange: (text: string) => void;
  onJobDescChange: (text: string) => void;
  onFileSelect: (file: File, options?: ResumeFileSelectionOptions) => void | boolean | Promise<void | boolean>;
  commandUploadName?: string | null;
  onRun: () => void;
  freeUsesRemaining: number;
  /** The server has answered what's left; until then a signed-in person isn't promised a free report. */
  freeStatusKnown?: boolean;
  accountCheck?: ReviewAccountCheck;
  user: AuthUser | null;
  onSampleReport: () => void;
  onOpenLastReport?: () => void;
  loadedJobContext: LoadedJobContext | null;
  onExportPdf?: () => void;
  isExporting: boolean;
  isSample: boolean;
  onNewReport: () => void;
  onForgetReport?: (source: HTMLElement) => void;
  onKeepReport?: () => void;
  isSavingReport?: boolean;
  reportSaveError?: string | null;
  onUpgrade: () => void;
  justUnlocked: boolean;
  highlightSection?: string | null;
  hasPaidAccess: boolean;
  analysisStartedAt: number | null;
  analysisStage?: GenerationStage | null;
  onCancelAnalysis: () => void;
  onRetryAnalysis: () => void;
  comparisonBaseline?: ReportData | null;
  onStartRevision: () => void;
  onReadAgainstPosting?: () => void;
  focusPosting?: boolean;
  postingIssue: string | null;
  onLeavePosting: () => void;
  /** This run is a posting read on the pass; the input says it doesn't use a report. */
  postingReadIncluded?: boolean;
  resumeOnFile?: { state: ResumeOnFileState; offer?: "keep" | "replace" | null; onKeep: (fileName: string | null) => void; onRemove: () => void } | null;
  /** How long this visit's report took to arrive; null when it was restored or sampled. */
  readDurationMs?: number | null;
  /** Ask-first: the questions to show before this report, until the person writes or skips. */
  askFirst?: { report: ReportData; questions: AskFirstQuestion[] } | null;
  onAskFirstWrite?: (answers: AskFirstAnswers) => void;
  onAskFirstSkip?: () => void;
  /** The report is being written again from the answers. */
  rebuilding?: boolean;
  /** How many answers the shown report was written from; 0 for a first read. */
  rebuiltAnswers?: number;
  /** What is being read: a resume, or a LinkedIn profile from its PDF export. */
  document?: "resume" | "linkedin";
};

export default function ResumeModeSection({
  report,
  storedLineAnswers,
  answerRecovery,
  isLoading,
  isStreaming,
  resumeText,
  jobDescription,
  onResumeTextChange,
  onJobDescChange,
  onFileSelect,
  commandUploadName,
  onRun,
  freeUsesRemaining,
  freeStatusKnown = true,
  accountCheck,
  user,
  onSampleReport,
  onOpenLastReport,
  loadedJobContext,
  onExportPdf,
  isExporting,
  isSample,
  onNewReport,
  onForgetReport,
  onKeepReport,
  isSavingReport,
  reportSaveError,
  onUpgrade,
  justUnlocked,
  highlightSection,
  hasPaidAccess,
  analysisStartedAt,
  analysisStage = null,
  onCancelAnalysis,
  onRetryAnalysis,
  comparisonBaseline = null,
  onStartRevision,
  onReadAgainstPosting,
  focusPosting = false,
  postingIssue,
  onLeavePosting,
  postingReadIncluded = false,
  resumeOnFile = null,
  readDurationMs = null,
  askFirst = null,
  onAskFirstWrite,
  onAskFirstSkip,
  rebuilding = false,
  rebuiltAnswers = 0,
  document = "resume",
}: ResumeModeSectionProps) {
  if ((!report || rebuilding) && isStreaming) {
    return (
      <div className="workspace-pane h-full overflow-y-auto bg-body">
        <div className="h-full">
          <AnalysisScanning
            mode={document}
            startedAt={analysisStartedAt}
            stage={analysisStage}
            resumeText={resumeText}
            onCancel={onCancelAnalysis}
            onRetry={rebuilding ? undefined : onRetryAnalysis}
            title={rebuilding ? "Writing it up from your answers." : undefined}
          />
        </div>
      </div>
    );
  }

  // The page isn't ready: the questions a recruiter would ask come before the report (ask-first).
  if (report && askFirst && askFirst.report === report && onAskFirstWrite && onAskFirstSkip) {
    return (
      <div className="workspace-pane h-full overflow-y-auto bg-mineral">
        <AskFirst
          report={askFirst.report}
          questions={askFirst.questions}
          resumeText={resumeText}
          onWrite={onAskFirstWrite}
          onSkip={onAskFirstSkip}
        />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="workspace-pane h-full overflow-y-auto bg-mineral">
        <InputPanel
          resumeText={resumeText}
          jobDescription={jobDescription}
          onResumeTextChange={onResumeTextChange}
          onJobDescChange={onJobDescChange}
          onFileSelect={onFileSelect}
          commandUploadName={commandUploadName}
          onRun={onRun}
          isLoading={isLoading}
          freeUsesRemaining={freeUsesRemaining}
          freeStatusKnown={freeStatusKnown}
          accountCheck={accountCheck}
          user={user}
          onSampleReport={onSampleReport}
          onOpenLastReport={onOpenLastReport}
          loadedJobContext={loadedJobContext}
          isRevision={Boolean(comparisonBaseline)}
          focusPosting={focusPosting}
          postingIssue={postingIssue}
          onLeavePosting={onLeavePosting}
          postingReadIncluded={postingReadIncluded}
          resumeOnFile={resumeOnFile}
          document={document}
        />
      </div>
    );
  }

  // The initial workspace allowance is optimistic. A sample must wait for the actual balance.
  const balancePending = Boolean(accountCheck) || (!hasPaidAccess && !freeStatusKnown);
  const entry = isSample ? reportEntry(user, balancePending) : undefined;
  // Unlike a public link, the workspace also knows when this browser has used its guest report.
  const sampleEntry = entry?.free && freeUsesRemaining <= 0 ? { label: "New report", compact: "New report" } : entry;

  return (
    <ReportPanel
      sampleEntry={sampleEntry}
      report={report}
      storedLineAnswers={storedLineAnswers}
      answerRecovery={answerRecovery}
      resumeText={resumeText}
      isLoading={isLoading}
      isStreaming={isStreaming}
      hasJobDescription={hasEffectiveJobDescriptionValue(jobDescription)}
      onExportPdf={onExportPdf}
      isExporting={isExporting}
      isSample={isSample}
      onNewReport={onNewReport}
      onForgetReport={onForgetReport}
      onKeepReport={onKeepReport}
      isSavingReport={isSavingReport}
      reportSaveError={reportSaveError}
      freeUsesRemaining={balancePending ? undefined : freeUsesRemaining}
      onUpgrade={onUpgrade}
      isGated={false}
      justUnlocked={justUnlocked}
      highlightSection={highlightSection}
      hasPaidAccess={hasPaidAccess}
      analysisStartedAt={analysisStartedAt}
      onCancelAnalysis={onCancelAnalysis}
      onRetryAnalysis={onRetryAnalysis}
      comparisonBaseline={comparisonBaseline}
      onStartRevision={onStartRevision}
      onReadAgainstPosting={onReadAgainstPosting}
      readDurationMs={readDurationMs}
      rebuiltAnswers={rebuiltAnswers}
      isSignedIn={Boolean(user)}
    />
  );
}
