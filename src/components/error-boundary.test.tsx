import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/lovable-error-reporting", () => ({ reportLovableError: vi.fn() }));

import { reportLovableError } from "@/lib/lovable-error-reporting";
import { ErrorBoundary } from "./error-boundary";

let shouldThrow = true;
function Flaky({ label }: { label: string }) {
  if (shouldThrow) throw new Error("Cannot read properties of undefined (reading 'map')");
  return <p>{label}</p>;
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    shouldThrow = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps a failure in place and reports it", () => {
    render(
      <div>
        <p>Neighbour</p>
        <ErrorBoundary name="chat_card:spending">
          <Flaky label="Spending" />
        </ErrorBoundary>
      </div>,
    );
    expect(screen.getByText("Neighbour")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Couldn’t show this.");
    expect(screen.getByText("Tap to retry")).toBeTruthy();
    expect(vi.mocked(reportLovableError)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ boundary: "chat_card:spending" }),
    );
  });

  it("tap to retry draws the content again", () => {
    render(
      <ErrorBoundary name="x">
        <Flaky label="Back again" />
      </ErrorBoundary>,
    );
    shouldThrow = false;
    fireEvent.click(screen.getByRole("alert"));
    expect(screen.getByText("Back again")).toBeTruthy();
  });

  it("tries again by itself when its resetKey changes", () => {
    const { rerender } = render(
      <ErrorBoundary name="panel" resetKey="activity">
        <Flaky label="Panel" />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    shouldThrow = false;
    rerender(
      <ErrorBoundary name="panel" resetKey="beneficiaries">
        <Flaky label="Panel" />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Panel")).toBeTruthy();
  });

  it("uses a custom fallback for full-screen overlays", () => {
    render(
      <ErrorBoundary name="camera" fallback={() => <p>Camera fallback</p>}>
        <Flaky label="Camera" />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Camera fallback")).toBeTruthy();
  });
});
