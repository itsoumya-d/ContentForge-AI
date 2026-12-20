// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TaskHandlers = {
  onState: (snap: { bytesTransferred: number; totalBytes: number }) => void;
  onError: (err: Error) => void;
  onComplete: () => Promise<void>;
};

const {
  authState,
  toastSuccess,
  toastError,
  refMock,
  uploadMock,
  getDownloadURLMock,
  registerDocumentMock,
  tasks,
} = vi.hoisted(() => ({
  authState: { currentUser: { uid: "u-1" } as { uid: string } | null },
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  refMock: vi.fn((_storage: unknown, path: string) => ({ fullPath: path })),
  tasks: [] as TaskHandlers[],
  uploadMock: vi.fn(),
  getDownloadURLMock: vi.fn(),
  registerDocumentMock: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));
vi.mock("@/lib/firebase/config", () => ({
  storage: { bucket: "test" },
  auth: authState,
}));
vi.mock("firebase/storage", () => ({
  ref: refMock,
  uploadBytesResumable: uploadMock,
  getDownloadURL: getDownloadURLMock,
}));
vi.mock("@/lib/actions/documents", () => ({
  registerDocument: registerDocumentMock,
}));

import { UploadZone } from "@/components/dashboard/upload-zone";

function dropFiles(files: File[]) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: files });
  fireEvent.change(input);
}

beforeEach(() => {
  tasks.length = 0;
  authState.currentUser = { uid: "u-1" };
  uploadMock.mockImplementation((_storageRef: { fullPath: string }) => {
    const task = {
      snapshot: { ref: _storageRef },
      on(
        _event: string,
        onState: TaskHandlers["onState"],
        onError: TaskHandlers["onError"],
        onComplete: TaskHandlers["onComplete"]
      ) {
        tasks.push({ onState, onError, onComplete });
      },
    };
    return task;
  });
  getDownloadURLMock.mockResolvedValue("https://example.invalid/file.pdf");
  registerDocumentMock.mockResolvedValue({ id: "doc-1" });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:preview-1"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("UploadZone edge cases", () => {
  it("blocks upload when signed out and reports an error toast", async () => {
    authState.currentUser = null;
    render(<UploadZone />);
    dropFiles([new File(["hello"], "notes.txt", { type: "text/plain" })]);
    await waitFor(() => expect(screen.getByText("notes.txt")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));

    expect(toastError).toHaveBeenCalledWith("You must be logged in to upload files.");
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("reports bounded progress instead of NaN for empty zero-byte files", async () => {
    render(<UploadZone />);
    dropFiles([new File([], "empty.txt", { type: "text/plain" })]);
    await waitFor(() => expect(screen.getByText("empty.txt")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
    act(() => {
      tasks[0].onState({ bytesTransferred: 0, totalBytes: 0 });
    });

    expect(screen.queryByText(/NaN/)).toBeNull();
    expect(screen.getByText("0% • Uploading...")).toBeTruthy();

    await act(async () => {
      await tasks[0].onComplete();
    });

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
  });

  it("catches getDownloadURL failures and exits uploading state with error text", async () => {
    getDownloadURLMock.mockRejectedValueOnce(new Error("permission-denied"));
    render(<UploadZone />);
    dropFiles([new File(["pdf"], "report.pdf", { type: "application/pdf" })]);
    await waitFor(() => expect(screen.getByText("report.pdf")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
    await act(async () => {
      await tasks[0].onComplete();
    });

    await waitFor(() => expect(screen.getByText("permission-denied")).toBeTruthy());
    expect(toastError).toHaveBeenCalledWith("Some files failed to upload.");
    expect(screen.getByRole("button", { name: "Upload files" })).toHaveProperty("disabled", false);
  });

  it("settles sibling uploads independently when one registerDocument call fails", async () => {
    registerDocumentMock
      .mockRejectedValueOnce(new Error("firestore timeout"))
      .mockResolvedValueOnce({ id: "doc-2" });

    render(<UploadZone />);
    dropFiles([
      new File(["a"], "first.pdf", { type: "application/pdf" }),
      new File(["b"], "second.pdf", { type: "application/pdf" }),
    ]);
    await waitFor(() => expect(screen.getByText("second.pdf")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
    await act(async () => {
      await tasks[0].onComplete();
      await tasks[1].onComplete();
    });

    await waitFor(() => expect(screen.getByText("firestore timeout")).toBeTruthy());
    expect(registerDocumentMock).toHaveBeenCalledTimes(2);
    expect(toastError).toHaveBeenCalledWith("Some files failed to upload.");
  });

  it("surfaces storage upload error messages cleanly", async () => {
    render(<UploadZone />);
    dropFiles([new File(["data"], "broken.pdf", { type: "application/pdf" })]);
    await waitFor(() => expect(screen.getByText("broken.pdf")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
    act(() => {
      tasks[0].onError(new Error("network offline"));
    });

    await waitFor(() => expect(screen.getByText("network offline")).toBeTruthy());
    expect(toastError).toHaveBeenCalledWith("Some files failed to upload.");
  });

  it("updates the right file by stable id when another queued file is removed mid-upload", async () => {
    render(<UploadZone />);
    dropFiles([
      new File(["one"], "first.pdf", { type: "application/pdf" }),
      new File(["two"], "second.pdf", { type: "application/pdf" }),
    ]);
    await waitFor(() => expect(screen.getByText("second.pdf")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
    act(() => {
      tasks[0].onState({ bytesTransferred: 25, totalBytes: 100 });
      tasks[1].onState({ bytesTransferred: 50, totalBytes: 100 });
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove first.pdf" }));
    expect(screen.queryByText("first.pdf")).toBeNull();

    act(() => {
      tasks[1].onState({ bytesTransferred: 80, totalBytes: 100 });
    });
    expect(screen.getByText("80% • Uploading...")).toBeTruthy();

    await act(async () => {
      await tasks[0].onComplete();
      await tasks[1].onComplete();
    });
    expect(screen.getByText("second.pdf")).toBeTruthy();
  });

  it("revokes object preview URLs when clearing all queued files", async () => {
    render(<UploadZone />);
    dropFiles([new File(["img"], "photo.png", { type: "image/png" })]);
    await waitFor(() => expect(screen.getByText("photo.png")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByText("photo.png")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
  });
});
