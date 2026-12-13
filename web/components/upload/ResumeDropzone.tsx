"use client";

import { cadenceEnabled } from "@/lib/launch/flags";
import { fileReadFailure, type FileReadFailure } from "@/lib/reports/file-read";
import { useState, useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";
import { useDropzone, type DropEvent, type FileRejection } from "react-dropzone";
import { ArrowRight, ArrowUp, CircleNotch, FilePdf, FileText, WarningCircle, X } from "@phosphor-icons/react";
import { Paper } from "@/components/materials/Paper";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { ChangeEvent, RefObject } from "react";
import styles from "./ResumeDropzone.module.css";

interface ResumeDropzoneProps {
    onFileSelect: (file: File, onFailure: (failure: FileReadFailure) => void) => void | boolean | Promise<void | boolean>;
    isProcessing?: boolean;
    className?: string;
    /** Show file name when uploaded */
    fileName?: string | null;
    /** Callback to remove file */
    onRemoveFile?: () => void;
    /** Reports whether the current file selection is invalid. */
    onValidationStateChange?: (hasError: boolean) => void;
    /** An alternate input method beside the file picker, including after a rejection. */
    onPasteText?: () => void;
    hasDraft?: boolean;
    pickerRef?: RefObject<HTMLButtonElement | null>;
    /** Replaces "Ready to review" when the file was read but can't be reviewed. */
    readyLabel?: string;
    /** Replaces "Remove" when the card shows something other than a file just chosen (a resume kept on file). */
    removeLabel?: string;
    /** What is being uploaded; a LinkedIn profile PDF gets its own words (Nov 10, 2026). */
    document?: "resume" | "linkedin";
}

const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024;

function formatMegabytes(bytes: number) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function ResumeDropzone({
    onFileSelect,
    isProcessing = false,
    className,
    fileName,
    readyLabel = "Ready to review",
    removeLabel,
    document = "resume",
    onRemoveFile,
    onValidationStateChange,
    onPasteText,
    hasDraft = false,
    pickerRef,
}: ResumeDropzoneProps) {
    const [error, setError] = useState<FileReadFailure | null>(null);
    const [rejectedFile, setRejectedFile] = useState<File | null>(null);
    const [localFileName, setLocalFileName] = useState<string | null>(null);
    const [readingFileName, setReadingFileName] = useState<string | null>(null);
    const selectionRef = useRef({ id: 0, pending: false });
    const successActionRef = useRef<HTMLButtonElement>(null);
    const localPickerRef = useRef<HTMLButtonElement>(null);
    const chooseActionRef = pickerRef ?? localPickerRef;
    const shouldMoveFocusOnSuccessRef = useRef(false);
    const shouldRestoreChooseFocusRef = useRef(false);
    const displayFileName = fileName !== undefined ? fileName : localFileName;
    const isBusy = isProcessing || readingFileName !== null;

    useEffect(() => () => {
        selectionRef.current.id += 1;
    }, []);

    useEffect(() => {
        if (!displayFileName || isBusy || !shouldMoveFocusOnSuccessRef.current) return;

        shouldMoveFocusOnSuccessRef.current = false;
        const frame = window.requestAnimationFrame(() => {
            successActionRef.current?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [displayFileName, isBusy]);

    useEffect(() => {
        if (displayFileName || error || !shouldRestoreChooseFocusRef.current) return;
        shouldRestoreChooseFocusRef.current = false;
        const frame = window.requestAnimationFrame(() => chooseActionRef.current?.focus({ preventScroll: true }));
        return () => window.cancelAnimationFrame(frame);
    }, [chooseActionRef, displayFileName, error]);

    // A server delay enables a manual retry. Never upload a file on a timer.
    useEffect(() => {
        if (!error?.retryAt) return;
        const timer = window.setTimeout(() => {
            setError(current => current === error ? { message: "You can try uploading this file again.", retry: true } : current);
        }, Math.max(0, error.retryAt - Date.now()));
        return () => window.clearTimeout(timer);
    }, [error]);

    const onDrop = useCallback(async (acceptedFiles: File[], fileRejections: FileRejection[], event?: DropEvent) => {
        if (isProcessing || selectionRef.current.pending || (!acceptedFiles.length && !fileRejections.length)) return;
        if (event && !Array.isArray(event) && event.type === "drop") {
            shouldMoveFocusOnSuccessRef.current = false;
        }
        setError(null);
        setRejectedFile(null);
        onValidationStateChange?.(false);

        const selectedFile = acceptedFiles[0] ?? fileRejections[0]?.file;
        if (selectedFile && selectedFile.size > MAX_FILE_SIZE_BYTES) {
            shouldMoveFocusOnSuccessRef.current = false;
            setRejectedFile(selectedFile);
            setError({ message: `This file is ${formatMegabytes(selectedFile.size)}. Choose a PDF or DOCX under 4 MB.` });
            onValidationStateChange?.(true);
            return;
        }

        // Handle rejections (wrong type, too big)
        if (fileRejections.length > 0) {
            shouldMoveFocusOnSuccessRef.current = false;
            const rejection = fileRejections[0];
            setRejectedFile(rejection.file);
            onValidationStateChange?.(true);
            if (rejection.errors.some((item) => item.code === "file-too-large")) {
                setError({ message: `This file is ${formatMegabytes(rejection.file.size)}. Choose a PDF or DOCX under 4 MB.` });
            } else if (rejection.errors[0]?.code === "file-invalid-type") {
                setError({ message: "That file type won’t open here. Choose a PDF or DOCX." });
            } else {
                setError({ message: rejection.errors[0]?.message || "We couldn’t read this file. Try another PDF or DOCX." });
            }
            return;
        }

        if (acceptedFiles.length > 0) {
            const file = acceptedFiles[0];
            const selectionId = ++selectionRef.current.id;
            selectionRef.current.pending = true;
            setReadingFileName(file.name);
            try {
                let problem: FileReadFailure | undefined;
                const accepted = await onFileSelect(file, failure => { problem = failure; });
                if (selectionId !== selectionRef.current.id) return;
                if (accepted === false && problem) {
                    setRejectedFile(file);
                    setError(problem);
                    onValidationStateChange?.(true);
                    shouldMoveFocusOnSuccessRef.current = false;
                } else if (accepted !== false && fileName === undefined) {
                    setLocalFileName(file.name);
                }
            } catch {
                if (selectionId !== selectionRef.current.id) return;
                setRejectedFile(file);
                setError(fileReadFailure({}));
                onValidationStateChange?.(true);
                shouldMoveFocusOnSuccessRef.current = false;
            } finally {
                if (selectionId === selectionRef.current.id) {
                    selectionRef.current.pending = false;
                    setReadingFileName(null);
                }
            }
        }
    }, [onFileSelect, fileName, isProcessing, onValidationStateChange]);

    const handleRemoveFile = (event: ReactMouseEvent<HTMLButtonElement>) => {
        shouldRestoreChooseFocusRef.current = event.detail === 0;
        shouldMoveFocusOnSuccessRef.current = false;
        setLocalFileName(null);
        setRejectedFile(null);
        setError(null);
        onValidationStateChange?.(false);
        if (!rejectedFile && onRemoveFile) {
            onRemoveFile();
        }
    };

    const handleNativeFileChange = (event: ChangeEvent<HTMLInputElement>) => {
        const selectedFile = event.currentTarget.files?.[0];
        if (!selectedFile || selectedFile.size <= MAX_FILE_SIZE_BYTES) return;

        event.stopPropagation();
        shouldMoveFocusOnSuccessRef.current = false;
        setLocalFileName(null);
        setRejectedFile(selectedFile);
        setError({ message: `This file is ${formatMegabytes(selectedFile.size)}. Choose a PDF or DOCX under 4 MB.` });
        onValidationStateChange?.(true);
    };

    const { getRootProps, getInputProps, isDragActive, isDragReject, open } = useDropzone({
        onDrop,
        accept: {
            "application/pdf": [".pdf"],
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
        },
        maxFiles: 1,
        maxSize: MAX_FILE_SIZE_BYTES,
        disabled: isBusy,
        multiple: false,
        // In Cadence, the file picker and the paste action share the same drop target.
        noClick: cadenceEnabled,
        noKeyboard: true,
    });

    const openFilePicker = (event: ReactMouseEvent<HTMLButtonElement>) => {
        shouldMoveFocusOnSuccessRef.current = event.detail === 0;
        open();
    };

    const handleDropzonePointerDown = useCallback(() => {
        shouldMoveFocusOnSuccessRef.current = false;
    }, []);

    const pasteAction = cadenceEnabled && onPasteText && (
        <button
            type="button"
            className={cn(styles.paste, "riyp-type-action")}
            data-testid="workspace-paste-mode"
            disabled={isBusy}
            onClick={onPasteText}
        >
            {hasDraft ? "Use pasted text" : "Paste text"} <ArrowRight size={18} aria-hidden="true" />
        </button>
    );

    return (
        <div className={cn("w-full", cadenceEnabled && styles.cadence, className)}>
            <input {...getInputProps()} type="file" onChangeCapture={handleNativeFileChange} suppressHydrationWarning aria-label={document === "linkedin" ? "Upload your LinkedIn profile PDF" : "Upload resume file (PDF or DOCX)"} />
            {readingFileName || (displayFileName && !error) ? (
                <Paper kind="plain" className={cn(styles.accepted, "ui-state-enter")} aria-busy={isBusy}>
                    <span
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                        className="flex min-w-0 items-center gap-4 text-sm font-medium text-brand"
                    >
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand/10">
                            {isBusy ? <CircleNotch aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" /> : <FileText aria-hidden="true" className="size-5" weight="duotone" />}
                        </span>
                        <span className="min-w-0">
                            <span className={cn("block truncate text-foreground", cadenceEnabled ? "riyp-type-control" : "text-base font-medium")}>{readingFileName || displayFileName}</span>
                            <span className={cn("mt-1 block text-muted-foreground", cadenceEnabled ? "riyp-type-caption" : "text-xs font-normal")}>{isBusy ? (document === "linkedin" ? "Reading your LinkedIn PDF…" : "Reading your resume file…") : readyLabel}</span>
                        </span>
                    </span>
                    <Button
                        ref={successActionRef}
                        aria-label={removeLabel ?? `Remove ${displayFileName}`}
                        variant="quiet"
                        size="sm"
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={handleRemoveFile}
                        disabled={isBusy}
                   >
                        {removeLabel ?? "Remove"}
                    </Button>
                </Paper>
            ) : rejectedFile && error ? (
                <Paper kind="plain" className={styles.rejected}>
                    <div className={styles.rejectedFile}>
                        <div className="flex min-w-0 items-center gap-4">
                            <span className="flex size-11 shrink-0 items-center justify-center text-destructive">
                                <FilePdf className="size-10" weight="duotone" />
                            </span>
                            <div className="min-w-0">
                                <p className={cn("truncate text-foreground", cadenceEnabled ? "riyp-type-control" : "text-base font-semibold")}>{rejectedFile.name}</p>
                                <p className="mt-1 text-sm tabular-nums text-muted-foreground riyp-type-caption">{formatMegabytes(rejectedFile.size)}</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            aria-label={`Remove ${rejectedFile.name}`}
                            onClick={handleRemoveFile}
                            className="focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        >
                            <X className="size-4" weight="bold" />
                        </button>
                    </div>
                    <div className="mt-5 flex items-center gap-2 text-destructive">
                        <WarningCircle className="size-5 shrink-0" weight="bold" />
                        <p role="alert" className="text-base riyp-type-input">{error.message}</p>
                    </div>
                    <div className={cadenceEnabled ? styles.retry : "contents"}>
                        {error.retry && (
                            <Button
                                type="button"
                                disabled={Boolean(error.retryAt) || isBusy}
                                onClick={(event) => {
                                    shouldMoveFocusOnSuccessRef.current = event.detail === 0;
                                    void onDrop([rejectedFile], []);
                                }}
                                className={cadenceEnabled ? undefined : "mt-5"}
                            >
                                Retry upload
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant={error.retry ? "quiet" : "primary"}
                            onClick={openFilePicker}
                            className={cadenceEnabled ? undefined : "mt-5"}
                        >
                            Choose another file
                        </Button>
                        {pasteAction}
                    </div>
                </Paper>
            ) : cadenceEnabled ? (
                <div
                    {...getRootProps()}
                    className={cn(styles.picker, isDragActive && styles.dragActive, isDragReject && styles.dragRejected)}
                    onPointerDown={handleDropzonePointerDown}
                >
                    <div className={styles.actions}>
                        <Button
                            type="button"
                            ref={chooseActionRef}
                            size="lg"
                            className="riyp-type-action"
                            aria-describedby="workspace-file-types"
                            onClick={openFilePicker}
                            disabled={isBusy}
                        >
                            <ArrowUp size={18} aria-hidden="true" /> Choose a file
                        </Button>
                        {pasteAction}
                    </div>
                    <p id="workspace-file-types" className="riyp-type-figure-caption">
                        {isDragActive && !isDragReject
                            ? "Drop your file here."
                            : <>{document === "linkedin" ? "LinkedIn PDF" : "PDF or DOCX"}{" · "}Up to 4 MB</>}
                    </p>
                </div>
            ) : (
                <Paper
                    kind="plain"
                    {...getRootProps()}
                    onPointerDown={handleDropzonePointerDown}
                    className={cn(
                        styles.drop,
                        isDragActive && styles.dragActive,
                        isDragReject && styles.dragRejected,
                        isBusy && styles.processing
                    )}
                >
                    <div className={styles.details}>
                        <p className={styles.title}>
                            <span className={styles.desktopTitle}>{document === "linkedin" ? "Drop your LinkedIn PDF here." : "Drop your resume here."}</span>
                            <span className={styles.mobileTitle}>{document === "linkedin" ? "Add your LinkedIn PDF." : "Add your resume."}</span>
                        </p>
                        <p className={styles.quiet}>{document === "linkedin" ? "The PDF LinkedIn saves for you, up to 4 MB." : "PDF or Word, up to 4 MB."}</p>
                    </div>
                    <Button
                        type="button"
                        ref={chooseActionRef}
                        variant="quiet"
                        size="sm"
                        onClick={(event) => {
                            event.stopPropagation();
                            openFilePicker(event);
                        }}
                        disabled={isBusy}
                    >
                        Choose a file
                    </Button>
                </Paper>
            )}
        </div>
    );
}
