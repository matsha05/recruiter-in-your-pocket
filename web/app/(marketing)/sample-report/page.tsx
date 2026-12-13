import type { Metadata } from "next";
import { defaultShareImage } from "@/lib/seo/share-cards";
import Footer from "@/components/landing/Footer";
import WorkspaceClient from "@/components/workspace/WorkspaceClient";
import type { ReportData } from "@/components/workspace/report/ReportTypes";
import { SamplePersonProvider } from "@/components/workspace/report/SamplePerson";
import { withJordanSampleContext } from "@/lib/reports/sample-report";
import { SAMPLE_REPORTS, samplePath } from "@/lib/reports/sample-reports";
import sampleReport from "@/public/sample-report.json";

// WorkspaceClient reads URL state. Render this public sample per request so the
// complete report is present in the initial response without a CSR-only bailout.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sample report",
  description: "A complete resume report on a fictional candidate, Jordan: what a recruiter takes from the resume, and the lines that need work.",
  alternates: {
    canonical: "/sample-report",
  },
  openGraph: {
    title: "Sample report: Jordan’s resume, start to finish",
    description: "A complete resume report on a fictional candidate: the feedback, the quoted lines behind it, and what to fix first.",
    url: "https://www.recruiterinyourpocket.com/sample-report",
    images: [defaultShareImage],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Sample report: Jordan’s resume, start to finish",
    description: "A complete resume report on a fictional candidate: the feedback, the quoted lines behind it, and what to fix first.",
    images: [defaultShareImage],
  },
};

export default function SampleReportPage() {
  return (
    <>
      <div className="sample-report-page-shell">
        <SamplePersonProvider value={{ person: "Jordan", samples: SAMPLE_REPORTS.map((sample) => ({ href: samplePath(sample), label: sample.situation, current: sample.slug === null })) }}>
          <WorkspaceClient initialReport={withJordanSampleContext(sampleReport) as ReportData} />
        </SamplePersonProvider>
      </div>
      <Footer />
    </>
  );
}
