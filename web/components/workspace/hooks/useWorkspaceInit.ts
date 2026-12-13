import { useEffect } from "react";
import type { ReadonlyURLSearchParams } from "next/navigation";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { ReviewMode } from "@/components/workspace/ModeSwitcher";
import { isSampleParamEnabled } from "@/components/workspace/hooks/useSampleReport";
import { launchFlags } from "@/lib/launch/flags";

type WorkspaceInitOptions = {
  searchParams: ReadonlyURLSearchParams;
  setResumeText: Dispatch<SetStateAction<string>>;
  setSkipSample: Dispatch<SetStateAction<boolean>>;
  setReviewMode: Dispatch<SetStateAction<ReviewMode>>;
  pendingAutoRunRef: MutableRefObject<boolean>;
};

export function useWorkspaceInit({
  searchParams,
  setResumeText,
  setSkipSample,
  setReviewMode,
  pendingAutoRunRef
}: WorkspaceInitOptions) {
  useEffect(() => {
    const sampleRequested = isSampleParamEnabled(searchParams.get("sample"));
    const profileRequested = launchFlags.linkedInReview && searchParams.get("mode") === "linkedin";
    const pendingText = sessionStorage.getItem("pending_resume_text");
    const autoRun = sessionStorage.getItem("pending_auto_run");

    if (sampleRequested || profileRequested) {
      // An abandoned resume handoff must never replace a sample or run as a profile.
      setResumeText("");
      setSkipSample(!sampleRequested);
      pendingAutoRunRef.current = false;
      sessionStorage.removeItem("pending_resume_text");
      sessionStorage.removeItem("pending_auto_run");
    } else if (pendingText) {
      setResumeText(pendingText);
      sessionStorage.removeItem("pending_resume_text");
      sessionStorage.removeItem("pending_auto_run");
      setSkipSample(true);

      if (autoRun === "true") {
        pendingAutoRunRef.current = true;
      }
    }

    if (profileRequested) {
      setReviewMode("linkedin");
    }
  }, [searchParams, setResumeText, setSkipSample, setReviewMode, pendingAutoRunRef]);
}
