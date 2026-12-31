// Review 2, app account flows (31 Dec 2026). Every server call is mocked;
// nothing is sent. Synthetic phones only.
//   1  the personal resend countdown reads 1:00, never 0:60
//   2  account_on_other_number says the other number was asked (it always is)
//   3  News and offers: no SMS or WhatsApp switches; "off" still says no to both
//   4  the iOS listing does not claim screenshots are blocked (iOS cannot)
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prefs: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/lib/account-safety", async (original) => ({
  ...(await original<typeof import("@/lib/account-safety")>()),
  marketingPrefs: () => h.prefs(),
  saveMarketingPrefs: (p: unknown) => h.save(p),
}));

import { resendClock } from "@/lib/auth-phrases";
import { signupProblem } from "@/lib/signup";
import { NewsAndOffers } from "@/components/settings/news-and-offers";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("review2 app account flows", () => {
  it("1: the resend countdown is m:ss", () => {
    expect(resendClock(60)).toBe("1:00");
    expect(resendClock(59)).toBe("0:59");
    expect(resendClock(5)).toBe("0:05");
    expect(resendClock(0)).toBe("0:00");
  });

  it("2: account_on_other_number says the move was asked for, not 'if you asked'", () => {
    const words = signupProblem("account_on_other_number").message;
    expect(words).toMatch(/we have asked the other number to confirm/);
    expect(words).toMatch(/within 15 minutes/);
    expect(words).not.toMatch(/If you asked/);
    expect(words).not.toMatch(/WhatsApp/);
  });

  it("3: News and offers shows only email, push and in-app, and off turns all five off", async () => {
    const all = { push: true, email: true, sms: true, whatsapp: true, inapp: true };
    h.prefs.mockResolvedValue(all);
    h.save.mockImplementation((p: Record<string, boolean>) => Promise.resolve({ ...all, ...p }));
    render(<NewsAndOffers emailVerified />);
    await screen.findByText("Notifications");
    expect(screen.getByText("In the app")).toBeTruthy();
    expect(screen.getByText("Email")).toBeTruthy();
    expect(screen.queryByText("SMS")).toBeNull();
    expect(screen.queryByText("WhatsApp")).toBeNull();
    expect(screen.queryByText(/text message/i)).toBeNull();
    const master = screen.getAllByRole("switch")[0]!;
    fireEvent.click(master);
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save).toHaveBeenCalledWith({
      push: false,
      inapp: false,
      email: false,
      sms: false,
      whatsapp: false,
    });
  });

  it("4: the iOS description makes no screenshot claim", () => {
    const ios = readFileSync("fastlane/metadata/ios/en-US/description.txt", "utf8");
    expect(ios).not.toMatch(/screenshot/i);
    expect(ios).toMatch(/app switcher/);
  });
});
