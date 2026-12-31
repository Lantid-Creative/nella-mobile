// Review 2 (31 Dec 2026), regression hunt over tonight's test changes.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { busyScreen } from "@/lib/notification-route";

afterEach(cleanup);

describe("push pre-prompt never opens over a sheet (regressions-tests-2)", () => {
  // The 31 Dec push fix made an EMPTY focused field "calm" so the chat's
  // composer no longer blocks the pre-prompt. Our sheets are Radix dialogs
  // (role="dialog", no aria-modal), so the approval sheet with its PIN field
  // focused and empty used to read as calm too.
  it("an open approval sheet with an empty, focused PIN field is busy", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Approve payment</DialogTitle>
          <DialogDescription>₦5,000.00 to ADA OKAFOR</DialogDescription>
          <input aria-label="4-digit PIN" autoFocus />
        </DialogContent>
      </Dialog>,
    );
    expect((document.activeElement as HTMLInputElement | null)?.value).toBe("");
    expect(busyScreen()).toBe(true);
  });

  it("the chat's empty composer alone is still calm", () => {
    const input = document.createElement("textarea");
    document.body.append(input);
    input.focus();
    try {
      expect(busyScreen()).toBe(false);
    } finally {
      input.remove();
    }
  });
});
