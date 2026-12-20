"use client";

import React, { useCallback, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import {
    Upload,
    File,
    X,
    CheckCircle2,
    AlertCircle,
    FileText,
    Image as ImageIcon,
    Video,
    Music,
    Loader2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { storage, auth as clientAuth } from "@/lib/firebase/config";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { registerDocument } from "@/lib/actions/documents";

interface FileWithStatus {
    id: string;
    file: File;
    progress: number;
    status: "idle" | "uploading" | "completed" | "error";
    error?: string;
    preview?: string;
}

function computeUploadProgress(bytesTransferred: number, totalBytes: number): number {
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
        return bytesTransferred > 0 ? 100 : 0;
    }
    return Math.min(100, Math.max(0, Math.round((bytesTransferred / totalBytes) * 100)));
}

export function UploadZone() {
    const [files, setFiles] = useState<FileWithStatus[]>([]);
    const nextIdRef = useRef(0);

    const onDrop = useCallback((acceptedFiles: File[]) => {
        const newFiles = acceptedFiles.map((file) => {
            nextIdRef.current += 1;
            return {
                id: `upload-${nextIdRef.current}`,
                file,
                progress: 0,
                status: "idle" as const,
                preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
            };
        });
        setFiles((prev) => [...prev, ...newFiles]);
    }, []);

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDrop,
        accept: {
            "application/pdf": [".pdf"],
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
            "image/*": [".png", ".jpg", ".jpeg", ".webp"],
            "video/*": [".mp4", ".mov"],
            "audio/*": [".mp3", ".wav"],
            "text/plain": [".txt"]
        }
    });

    const updateFileById = (id: string, patch: Partial<FileWithStatus>) => {
        setFiles((prev) => {
            const idx = prev.findIndex((item) => item.id === id);
            if (idx === -1) return prev;
            const next = [...prev];
            next[idx] = { ...next[idx], ...patch };
            return next;
        });
    };

    const removeFile = (id: string) => {
        setFiles((prev) => {
            const target = prev.find((item) => item.id === id);
            if (target?.preview) {
                URL.revokeObjectURL(target.preview);
            }
            return prev.filter((item) => item.id !== id);
        });
    };

    const clearAllFiles = () => {
        setFiles((prev) => {
            for (const item of prev) {
                if (item.preview) {
                    URL.revokeObjectURL(item.preview);
                }
            }
            return [];
        });
    };

    const getFileIcon = (type: string) => {
        if (type.startsWith("image/")) return <ImageIcon className="h-4 w-4" />;
        if (type.startsWith("video/")) return <Video className="h-4 w-4" />;
        if (type.startsWith("audio/")) return <Music className="h-4 w-4" />;
        if (type === "application/pdf") return <FileText className="h-4 w-4" />;
        return <File className="h-4 w-4" />;
    };

    const handleUpload = async () => {
        if (files.length === 0) return;

        const user = clientAuth.currentUser;
        if (!user) {
            toast.error("You must be logged in to upload files.");
            return;
        }

        const pendingItems = files.filter((item) => item.status !== "completed");
        if (pendingItems.length === 0) return;

        const uploadPromises = pendingItems.map(async (fileItem) => {
            const file = fileItem.file;
            const storagePath = `users/${user.uid}/documents/${Date.now()}-${file.name}`;
            const storageRef = ref(storage, storagePath);
            const uploadTask = uploadBytesResumable(storageRef, file);

            return new Promise<void>((resolve, reject) => {
                uploadTask.on(
                    "state_changed",
                    (snapshot) => {
                        const progress = computeUploadProgress(
                            snapshot.bytesTransferred,
                            snapshot.totalBytes
                        );
                        updateFileById(fileItem.id, { progress, status: "uploading", error: undefined });
                    },
                    (error) => {
                        updateFileById(fileItem.id, { status: "error", error: error.message || "Upload failed" });
                        reject(error);
                    },
                    async () => {
                        try {
                            const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
                            await registerDocument({
                                name: file.name,
                                type: file.type,
                                size: file.size,
                                url: downloadURL,
                                storagePath: storagePath,
                            });

                            updateFileById(fileItem.id, { status: "completed", progress: 100, error: undefined });
                            resolve();
                        } catch (err) {
                            updateFileById(fileItem.id, {
                                status: "error",
                                error: err instanceof Error ? err.message : "Upload failed",
                            });
                            reject(err);
                        }
                    }
                );
            });
        });

        const results = await Promise.allSettled(uploadPromises);
        if (results.some((result) => result.status === "rejected")) {
            toast.error("Some files failed to upload.");
        } else {
            toast.success("All files uploaded and registered successfully!");
        }
    };

    const isUploading = files.some(f => f.status === "uploading");

    return (
        <div className="space-y-6">
            <div
                {...getRootProps()}
                className={cn(
                    "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-12 transition-all cursor-pointer",
                    isDragActive
                        ? "border-indigo-500 bg-indigo-500/5 ring-4 ring-indigo-500/10"
                        : "border-muted-foreground/20 hover:border-indigo-500/50 hover:bg-muted/50"
                )}
            >
                <input {...getInputProps()} />
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-indigo-500/10 mb-4">
                    <Upload className={cn("h-8 w-8 text-indigo-500 transition-transform", isDragActive && "animate-bounce")} />
                </div>
                <div className="text-center">
                    <p className="text-lg font-medium">
                        {isDragActive ? "Drop the files here" : "Click or drag files to upload"}
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">
                        Support for PDF, Word, Images, Audio, and Video (max 50MB)
                    </p>
                </div>
            </div>

            {files.length > 0 && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                        <h3 className="text-sm font-medium text-muted-foreground">
                            Queue ({files.length})
                        </h3>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={clearAllFiles}
                            className="h-8 text-xs hover:text-destructive"
                        >
                            Clear all
                        </Button>
                    </div>

                    <div className="grid gap-3">
                        {files.map((item) => (
                            <div
                                key={item.id}
                                className="group relative flex items-center gap-4 rounded-xl border bg-card p-3 transition-colors hover:bg-muted/30"
                            >
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                    {getFileIcon(item.file.type)}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <p className="truncate text-sm font-medium">
                                            {item.file.name}
                                        </p>
                                        <button
                                            type="button"
                                            aria-label={`Remove ${item.file.name}`}
                                            onClick={() => removeFile(item.id)}
                                            className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    </div>

                                    {item.status === "uploading" ? (
                                        <div className="space-y-1.5">
                                            <Progress value={item.progress} className="h-1" />
                                            <p className="text-[10px] text-muted-foreground">
                                                {item.progress}% • Uploading...
                                            </p>
                                        </div>
                                    ) : item.status === "error" && item.error ? (
                                        <p className="text-xs text-destructive">
                                            {item.error}
                                        </p>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">
                                            {(item.file.size / (1024 * 1024)).toFixed(2)} MB
                                        </p>
                                    )}
                                </div>

                                {item.status === "completed" && (
                                    <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                                )}
                                {item.status === "error" && (
                                    <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                                )}
                            </div>
                        ))}
                    </div>

                    <Button
                        onClick={handleUpload}
                        disabled={isUploading}
                        className="w-full h-11 bg-gradient-to-br from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700"
                    >
                        {isUploading ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Uploading and registering...
                            </>
                        ) : (
                            "Upload files"
                        )}
                    </Button>
                </div>
            )}
        </div>
    );
}
