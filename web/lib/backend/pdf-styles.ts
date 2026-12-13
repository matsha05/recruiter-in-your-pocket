type PrintFonts = { voice: string; ui: string } & (
  | { voiceItalic: string }
  | { voiceExtended: string; uiExtended: string }
);

// Give each subset its range. Otherwise Chromium may synthesize an unsupported
// character such as ễ from separate marks and corrupt its text when copied.
function face(family: string, weights: string, data: string, extended = false) {
  const range = extended
    ? "unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF;"
    : "unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;";
  return `@font-face {
    font-family: "${family}";
    src: url(data:font/woff2;base64,${data}) format("woff2");
    font-weight: ${weights};
    font-style: normal;
    font-display: block;
    ${range}
  }`;
}

export function pdfReportStyles(fonts: PrintFonts): string {
  const cadence = "uiExtended" in fonts;
  const ui = cadence ? '"Hanken Grotesk", Arial, sans-serif' : '"Schibsted Grotesk", Arial, sans-serif';
  const reading = cadence ? '"Source Serif 4", Georgia, serif' : '"Literata", Georgia, serif';
  const labelWeight = cadence ? 650 : 600;
  const faces = cadence ? [
    face("Source Serif 4", "200 900", fonts.voice),
    face("Source Serif 4", "200 900", fonts.voiceExtended, true),
    face("Hanken Grotesk", "100 900", fonts.ui),
    face("Hanken Grotesk", "100 900", fonts.uiExtended, true),
  ].join("\n") : `    @font-face {
      font-family: "Literata";
      src: url(data:font/woff2;base64,${fonts.voice}) format("woff2");
      font-style: normal;
      font-weight: 200 900;
      font-display: block;
    }
    @font-face {
      font-family: "Literata";
      src: url(data:font/woff;base64,${fonts.voiceItalic}) format("woff");
      font-style: italic;
      font-weight: 400;
      font-display: block;
    }
    @font-face {
      font-family: "Schibsted Grotesk";
      src: url(data:font/woff2;base64,${fonts.ui}) format("woff2");
      font-style: normal;
      font-weight: 400 900;
      font-display: block;
    }`;
  const colors = cadence ? `
      --ink: #102C26;
      --muted: #465F55;
      --line: #CFDAD2;
      --accent: #21634F;
      --tint: #E5ECE6;
      --inset: #FAFBF7;
      --brass: var(--accent);
      --miss-surface: var(--inset);
      --miss-line: var(--accent);
      --red-pen: #913D29;
      --blue-ink: var(--ink);
      --highlight: #D5F86A;` : `
      --ink: #111513;
      --muted: #5a605c;
      --line: #dfe0dc;
      --accent: #1f5a46;
      --tint: #e6efeb;
      --inset: #f4f4f1;
      --brass: #6b5400;
      --miss-surface: #fff6c2;
      --miss-line: #f2dc6b;
      --red-pen: #b42318;
      --blue-ink: #2448a8;
      --highlight: #ffe14d;`;
  return `
${faces}
    :root {
      --page: #ffffff;${colors}
    }
    @page { size: A4; margin: 18mm 17mm 16mm; background: var(--page); }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: var(--page); }
    body {
      font-family: ${ui};
      color: var(--ink);
      font-size: 11pt;
      line-height: 16pt;
      -webkit-font-smoothing: antialiased;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      overflow-wrap: anywhere;
    }
    p, li { orphans: 3; widows: 3; }
    strong { font-weight: ${labelWeight}; }
    header {
      display: flex; justify-content: space-between; align-items: flex-end;
      margin-bottom: 22px; padding-bottom: 14px;
      border-bottom: 1px solid var(--ink);
    }
    .brand-wordmark { font-family: ${ui}; font-size: 15pt; font-weight: 800; line-height: 20pt; letter-spacing: -0.015em; }
    .brand-in { font-family: ${reading}; font-style: italic; font-weight: 400; letter-spacing: 0; color: var(--accent); }
    .tagline { margin-top: 4px; font-size: 9pt; color: var(--muted); }
    .date { font-size: 9pt; line-height: 13pt; color: var(--muted); text-align: right; }
    .hero { padding-bottom: 20px; margin-bottom: 20px; break-inside: avoid; }
    .section-kicker {
      color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt;
      letter-spacing: 0.035em; margin-bottom: 6px; break-after: avoid;
    }
    h1 {
      font-family: ${reading};
      font-size: 18pt; font-weight: 400; line-height: 24pt;
      font-optical-sizing: auto; letter-spacing: -0.012em;
    }
    .verdict-rest { font-family: ${reading}; font-size: 13pt; line-height: 19pt; margin-top: 6px; }
    h2 { font-size: 14pt; font-weight: ${labelWeight}; line-height: 18pt; letter-spacing: -0.018em; break-after: avoid; }
    .hero-summary { margin-top: 13px; }
    .score-note { border-top: 1px solid var(--line); color: var(--muted); font-size: 9pt; line-height: 13pt; margin-top: 18px; padding-top: 10px; }
    .verdict-label { color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; letter-spacing: 0.08em; line-height: 13pt; text-transform: uppercase; margin-bottom: 8px; }
    .keep-section { margin-bottom: 26px; }
    .section { margin-bottom: 26px; }
    .section-header { margin-bottom: 13px; padding-bottom: 9px; border-bottom: 1px solid var(--line); break-after: avoid; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 11px; break-inside: avoid; }
    .checkbox { width: 11px; height: 11px; border: 1px solid var(--accent); flex: 0 0 11px; margin-top: 5px; }
    .signal-marker { width: 5px; height: 5px; flex: 0 0 5px; margin-top: 8px; border-radius: 50%; }
    .signal-marker.lands { background: var(--accent); }
    .signal-marker.context { border: 1px solid var(--ink); }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 25px; margin-bottom: 26px; }
    .signal-panel { padding-top: 12px; border-top: 1px solid var(--line); }
    .signal-panel h2 { margin-bottom: 13px; }
    .priority-section { padding-top: 12px; border-top: 1px solid var(--accent); }
    .priority-section .section-header { border: 0; padding-bottom: 0; }
    .count-lead { margin-top: 5px; color: var(--muted); font-size: 10pt; line-height: 15pt; }
    /* The marked page, as on the web: the candidate's line on the left, the recruiter's note in the margin. */
    .band { margin-top: 16px; max-width: 360px; }
    .band-name { font-weight: ${labelWeight}; }
    .band-scale { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; margin-top: 6px; }
    .band-bar { height: 4px; border-radius: 2px; background: var(--line); }
    .band-bar.current { background: var(--ink); }
    .band-anchor { margin-top: 6px; color: var(--muted); font-size: 10pt; line-height: 15pt; }
    .marked-row { display: grid; grid-template-columns: minmax(0, 1fr) 190px; gap: 22px; border-top: 1px solid var(--line); padding: 13px 0; break-inside: avoid; }
    .marked-row:first-child { border-top: 0; }
    .marked-section { color: var(--muted); font-size: 9pt; line-height: 13pt; margin-bottom: 4px; }
    .marked-line { font-family: ${reading}; font-size: 11.5pt; line-height: 17pt; }
    .marked-line.ink { border-left: 2px solid var(--blue-ink); padding-left: 10px; }
    .marked-revised { margin-top: 10px; border-left: 2px solid var(--blue-ink); padding-left: 10px; }
    .marked-revised-label { color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; }
    .marked-revised-text { font-family: ${reading}; font-size: 11pt; line-height: 16pt; margin-top: 2px; }
    .marked-revised-note { color: var(--muted); font-size: 9pt; line-height: 13pt; margin-top: 2px; }
    .marked-missing { border: 1px dashed var(--muted); border-radius: 6px; padding: 6px 10px; color: var(--muted); font-size: 10.5pt; line-height: 15pt; }
    .marked-missing.miss { border-color: var(--miss-line); background: var(--miss-surface); color: var(--brass); }
    .miss-mark { background: linear-gradient(transparent 52%, var(--highlight) 52%); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
    .marked-label { color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; }
    .marked-label.miss { color: var(--brass); letter-spacing: 0.08em; text-transform: uppercase; }
    .marked-definition { font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; margin-bottom: 5px; }
    .pen-note { border-left: 1px solid var(--accent); padding-left: 8px; color: var(--accent); font-family: ${reading}; font-style: italic; font-size: 10.5pt; line-height: 15pt; }
    .marked-why { margin-top: 5px; color: var(--muted); font-size: 10pt; line-height: 14pt; }
    .marked-questions { margin-top: 6px; }
    .marked-questions-label { color: var(--red-pen); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; }
    .marked-question { font-size: 10pt; line-height: 14pt; }
    .page-note { margin: 4px 0 12px; padding-left: 12px; border-left: 2px solid var(--accent); break-inside: avoid; }
    .page-note.gap { border-left-color: var(--red-pen); }
    .page-note-label { color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; margin-bottom: 3px; }
    .page-note.gap .page-note-label { color: var(--red-pen); }
    .rewrite-card { border: 1px solid var(--line); margin-bottom: 16px; break-inside: avoid; }
    .rewrite-heading { display: flex; justify-content: space-between; gap: 14px; color: var(--muted); font-size: 9pt; line-height: 13pt; padding: 10px 13px; border-bottom: 1px solid var(--line); }
    .rewrite-grid { display: grid; grid-template-columns: 1fr 1fr; }
    .col { padding: 13px 14px 16px; }
    .col.original { border-right: 1px solid var(--line); }
    .col.better { background: var(--tint); }
    .col-label { font-size: 9pt; line-height: 13pt; margin-bottom: 9px; color: var(--muted); font-weight: ${labelWeight}; }
    .content { font-size: 11pt; line-height: 16pt; }
    .note { padding: 12px 14px; background: var(--inset); font-size: 11pt; line-height: 16pt; color: var(--ink); }
    .note strong { display: block; font-size: 9pt; line-height: 13pt; margin-bottom: 4px; }
    .section > .note { margin-bottom: 16px; break-inside: avoid; break-after: avoid; }
    .rewrite-card > .note { border-top: 1px solid var(--line); }
    .tag-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; margin-top: 10px; }
    .tag-label { color: var(--muted); font-size: 10pt; margin-right: 5px; }
    .tag { display: inline-block; padding: 3px 8px; border: 1px solid var(--line); border-radius: 3px; font-size: 10pt; line-height: 14pt; }
    .positioning-suggestion { margin: 16px 0; padding-left: 15px; border-left: 2px solid var(--accent); }
    .positioning-suggestion p { font-size: 11pt; line-height: 16pt; }
    .alignment-meta { display: flex; flex-wrap: wrap; gap: 10px 18px; margin-top: 15px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 10pt; line-height: 15pt; }
    .meta-item strong { margin-right: 4px; }
    .alignment-section { padding-top: 12px; border-top: 1px solid var(--line); break-inside: avoid; }
    /* The worklist report (Nov 5, 2026): the score beside its rung, the write-up in the pen, one card per line. */
    .score-row { display: flex; align-items: flex-start; gap: 22px; margin-bottom: 14px; }
    .score { font-size: 30pt; font-weight: 800; line-height: 30pt; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
    .score-row .band { margin-top: 2px; }
    .first-pass { margin-top: 14px; }
    .pass-title { color: var(--accent); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; }
    .pass-lead { color: var(--muted); font-size: 9pt; line-height: 13pt; }
    .sort { display: flex; margin-top: 8px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); break-inside: avoid; }
    .sort > div { flex: 1 1 0; padding: 8px 12px 8px 0; }
    .sort > div + div { padding-left: 12px; border-left: 1px solid var(--line); }
    .sort-q { color: var(--muted); font-size: 8.5pt; font-weight: ${labelWeight}; line-height: 12pt; }
    .sort-a { font-size: 10.5pt; font-weight: ${labelWeight}; line-height: 15pt; margin-top: 2px; }
    .sort-why { color: var(--accent); font-family: ${reading}; font-style: italic; font-size: 10pt; line-height: 14pt; margin-top: 2px; }
    .posting-fit { margin-top: 10px; break-inside: avoid; }
    .posting-fit .note { color: var(--accent); font-family: ${reading}; font-size: 11pt; line-height: 16pt; }
    .posting-fit ul { margin: 6px 0 0 16px; padding: 0; font-size: 10pt; line-height: 14pt; }
    .posting-fit .label { font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; margin-top: 8px; }
    .posting-fit .how { color: var(--muted); font-size: 9pt; line-height: 13pt; margin-top: 4px; }
    .stop { margin-top: 10px; padding-top: 8px; border-top: 2px solid var(--red-pen); break-inside: avoid; }
    .stop-title { color: var(--red-pen); font-size: 9.5pt; font-weight: ${labelWeight}; line-height: 13pt; }
    .stop-line { margin-top: 6px; border: 1px solid var(--line); border-radius: 4px; padding: 6px 10px; font-family: ${reading}; font-size: 10.5pt; line-height: 15pt; text-decoration: line-through; text-decoration-color: var(--red-pen); }
    .stop-note { margin-top: 6px; font-size: 10pt; line-height: 14pt; }
    .write-up { margin-top: 14px; color: var(--accent); font-family: ${reading}; font-size: 11.5pt; line-height: 17pt; }
    .write-up p + p { margin-top: 9px; }
    .card { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; break-inside: avoid; }
    .card.keep { border-color: var(--accent); }
    .card-where { color: var(--brass); font-size: 9pt; font-weight: ${labelWeight}; line-height: 13pt; margin-bottom: 7px; }
    .card.keep .card-where { color: var(--accent); }
    .card-where-quiet { margin-left: 8px; color: var(--muted); font-weight: 400; }
    .card-line { font-family: ${reading}; font-size: 11.5pt; line-height: 17pt; margin-bottom: 8px; }
    .card-line.ink { border-left: 2px solid var(--blue-ink); padding-left: 10px; }
    .card-statement { border: 1px dashed var(--accent); border-radius: 6px; padding: 6px 10px; margin-bottom: 8px; color: var(--accent); font-family: ${reading}; font-style: italic; font-size: 10.5pt; line-height: 15pt; }
    .card .pen-note { margin-bottom: 8px; }
    .card-example { border-left: 2px solid var(--blue-ink); padding-left: 10px; font-family: ${reading}; font-size: 11pt; line-height: 16pt; }
    .blank { color: var(--blue-ink); }
    .blank-filled { color: var(--blue-ink); text-decoration: underline; text-decoration-color: rgba(36, 72, 168, 0.45); }
    .card-example-note { margin-top: 2px; color: var(--muted); font-size: 9pt; line-height: 13pt; }
    .card-question { margin-top: 8px; font-size: 10.5pt; font-weight: ${labelWeight}; line-height: 15pt; }
    .unlisted { color: var(--muted); font-size: 9.5pt; line-height: 14pt; margin-top: 4px; }
    .marked-questions-label.accent { color: var(--accent); }
    footer { margin-top: 26px; padding-top: 12px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; gap: 28px; font-size: 9pt; line-height: 13pt; color: var(--muted); }
  ${cadence ? cadencePrintStyles : ""}`;
}

// Use point sizes on the physical page. Keep the source and its note together,
// and let long assessments break between paragraphs instead of pushing the opening off page one.
const cadencePrintStyles = `
    @page {
      margin: 14mm 16mm 16mm;
      @bottom-left { content: "Recruiter in Your Pocket"; font: 475 9.5pt "Hanken Grotesk", Arial, sans-serif; color: var(--muted); }
      @bottom-right { content: counter(page) "  /  " counter(pages); font: 475 9.5pt "Hanken Grotesk", Arial, sans-serif; color: var(--muted); }
    }
    body { font-weight: 435; font-size: 10.5pt; line-height: 1.32; font-synthesis: none; }
    header { border-color: var(--accent); align-items: center; margin-bottom: 16pt; padding-bottom: 6pt; break-after: avoid; }
    header svg { width: 148pt; }
    header div { font-size: 11pt; font-weight: 565; color: var(--accent); }
    .date { font-size: 9.5pt; font-weight: 475; margin-left: 12pt; }
    .hero, .section, .keep-section { margin-bottom: 12pt; }
    .hero { break-inside: auto; padding: 0; }
    h1 { font-size: 29pt; line-height: 1.08; letter-spacing: -.036em; font-weight: 460; font-variation-settings: "opsz" 40; text-wrap: balance; break-after: avoid; }
    .score-row + h1 { display: flow-root; }
    .verdict-label + h1 { font-size: 23pt; line-height: 1.12; font-variation-settings: "opsz" 30; }
    h2 { font-size: 13pt; font-weight: 610; line-height: 1.24; color: var(--accent); }
    .verdict-rest, .first-pass, .write-up { clear: both; }
    .verdict-rest { text-wrap: pretty; font-size: 13.4pt; line-height: 1.32; font-weight: 460; letter-spacing: -.012em; margin-top: 6pt; }
    .verdict-label, .section-kicker, .marked-label.miss { text-transform: none; letter-spacing: normal; }
    .score-row { float: right; margin: 0 0 8pt 12pt; max-width: 161pt; align-items: start; gap: 8pt; break-after: avoid; }
    .score { position: relative; flex: none; display: grid; place-items: center; width: 50pt; height: 50pt; font-size: 20pt; line-height: 1; letter-spacing: -.05em; font-weight: 520; }
    .score svg { position: absolute; width: 100%; height: 100%; transform: rotate(-90deg); fill: none; stroke: var(--tint); stroke-width: 5; }
    .score circle + circle { stroke: var(--accent); stroke-linecap: round; }
    .score-row .band { margin-top: 2pt; }
    .score-row .band-scale { display: none; }
    .band-name { font-size: 11pt; font-weight: 610; }
    .band-anchor, .score-note { font-size: 9.5pt; line-height: 1.35; }
    .band-anchor { margin-top: 2pt; }
    .score-note { margin-top: 8pt; padding-top: 6pt; break-before: avoid; }
    .first-pass, .write-up { margin-top: 8pt; }
    .write-up p + p { margin-top: 5pt; }
    .sort-q, .sort-why, .card-where, .marked-section { font-size: 9.5pt; line-height: 1.3; }
    .sort > div { min-width: 0; }
    .sort-a { font-weight: 610; }
    .posting-fit { break-inside: auto; }
    .posting-fit li { display: block; }
    .posting-fit .label, .posting-fit .how { break-after: avoid; }
    .posting-fit span.note { display: block; padding: 2pt 0 0; background: none; font-size: inherit; line-height: inherit; }
    .write-up, .sort-why, .posting-fit .note, .pen-note, .card-statement {
      font-family: "Hanken Grotesk", Arial, sans-serif; font-style: normal; color: var(--ink);
    }
    .write-up, .pen-note { font-size: 10.5pt; line-height: 1.32; }
    .sort-why { color: var(--muted); }
    .priority-section { border-top: none; padding: 0; }
    .section-header { margin-bottom: 5pt; padding-bottom: 4pt; }
    .card, .card.keep { border: none; border-top: 1px solid var(--line); border-radius: 0; padding: 8pt 0; margin: 0; }
    .note-pair { display: grid; grid-template-columns: 41% 56.5%; justify-content: space-between; }
    .note-pair > div { min-width: 0; }
    .note-pair > div + div { padding-left: 10pt; border-left: 1px solid var(--line); }
    .card-line, .marked-line, .card-example, .marked-revised-text {
      font-size: 11.3pt; line-height: 1.27; font-weight: 460; letter-spacing: -.012em; font-variation-settings: "opsz" 16;
    }
    .card-line, .card-example { text-wrap: pretty; }
    .card-where { margin-bottom: 4pt; }
    .card-line, .card-statement, .card .pen-note { margin: 0; }
    .card-line.ink, .pen-note, .card-statement { border: none; padding: 0; }
    .miss-mark { background: linear-gradient(transparent 76%, var(--highlight) 76%) no-repeat; border-bottom: .5pt solid var(--accent); }
    .note-pair .miss-mark { background: var(--highlight); }
    .card-question, .marked-question { font-weight: 610; font-size: 10.5pt; line-height: 1.28; }
    .card-example, .marked-revised { margin-top: 8pt; border-color: var(--accent); }
    .card-question { margin-top: 5pt; }
    .card-example { margin-top: 6pt; font-size: 11pt; }
    .card-example-note { font: 475 9.5pt/1.3 "Hanken Grotesk", Arial, sans-serif; letter-spacing: normal; }
    .blank, .blank-filled { color: var(--accent); }
    .blank-filled { text-decoration: none; }
    .marked-row { grid-template-columns: minmax(0, 41fr) minmax(0, 56.5fr); gap: 12pt; }
    .marked-questions-label { color: var(--accent); }
    .marked-label { margin-bottom: 4pt; }
    .rewrite-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .unlisted { break-before: avoid; }
    .alignment-section { padding-top: 8pt; }
    .positioning-suggestion { margin: 7pt 0; }
    .alignment-meta { margin-top: 7pt; padding-top: 6pt; }
    footer { margin-top: 12pt; padding-top: 8pt; break-inside: avoid; }
    footer a { white-space: nowrap; color: var(--accent); text-underline-offset: 2pt; }
  `;
