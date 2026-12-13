"use client";

import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface ConfirmModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "default" | "destructive";
    loading?: boolean;
}

export default function ConfirmModal({
    isOpen,
    onClose,
    onConfirm,
    title,
    description,
    confirmText = "Confirm",
    cancelText = "Cancel",
    variant = "default",
    loading = false,
}: ConfirmModalProps) {
    const isDestructive = variant === "destructive";

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-[380px] p-6">
                <DialogHeader className="min-w-0 gap-y-3 text-left">
                    <DialogTitle className="riyp-type-figure-title pr-8">
                        {title}
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {description}
                    </DialogDescription>
                </DialogHeader>

                {/* Actions */}
                <div className="mt-2 flex min-w-0 flex-wrap gap-3">
                    <Button
                        variant="secondary"
                        className="flex-auto"
                        onClick={onClose}
                        disabled={loading}
                    >
                        {cancelText}
                    </Button>
                    <Button
                        variant={isDestructive ? "destructiveFinal" : "primary"}
                        className="flex-auto"
                        onClick={onConfirm}
                        isLoading={loading}
                    >
                        {confirmText}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
