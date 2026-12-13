"use client";

import { useState } from "react";
import { Wordmark, CadencePin } from "@/components/icons/Wordmark";
import { CadenceScore } from "@/components/report/CadenceScore";
import { Button } from "@/components/ui/button";
import { SAMPLE_PREVIEWS } from "@/lib/reports/sample-previews";

// Exercise production controls with the same public example as the report switcher.
export function CadenceControls() {
    const [item, setItem] = useState(0);
    const sample = SAMPLE_PREVIEWS[item];
    return (
        <main className="space-y-8 p-6 md:p-12">
            <Wordmark />
            <h1 className="riyp-type-title">Component checks</h1>
            <div className="flex flex-wrap items-center gap-8">
                <CadenceScore key={sample.fixture} variant="sample" score={sample.score} band={sample.band} />
                <Button onClick={() => setItem((item + 1) % SAMPLE_PREVIEWS.length)}>Next sample</Button>
            </div>
            <p className="riyp-type-quote">{sample.line}</p>
            <div className="flex items-center gap-2 riyp-type-label"><CadencePin /> Recruiter’s note</div>
            <p className="riyp-type-explanation">{sample.reason}</p>
            {[false, true].map(ink => (
                <div key={String(ink)} data-ink={ink ? "" : undefined} className="flex flex-wrap items-center gap-4 p-6">
                    <Button size="lg">Primary</Button>
                    <Button variant="secondary">Secondary</Button>
                    <Button variant="quiet">Quiet</Button>
                    <Button disabled>Disabled</Button>
                    <Button isLoading loadingLabel="Saving…">Save</Button>
                </div>
            ))}
            <Button variant="destructive">Delete</Button>
        </main>
    );
}
