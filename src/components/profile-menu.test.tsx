// The profile menu is grouped — Money, Payments, Security, App — with Help
// and Log out last, and a Limits row that names the level and opens the
// upgrade screen. The forgot-PIN flow says what a reset costs up front.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicUser } from "@/lib/api";

let perTransferKobo: number | null = 3_000_000;
let limitsFail = false;

vi.mock("@/lib/limits", async (original) => ({
  ...(await original<typeof import("@/lib/limits")>()),
  myLimits: () =>
    limitsFail ? Promise.reject(new Error("offline")) : Promise.resolve({ perTransferKobo }),
  clearLimits: () => {},
}));
vi.mock("@/lib/crypto-api", async (original) => ({
  ...(await original<typeof import("@/lib/crypto-api")>()),
  knownCryptoOffer: () => false,
  cryptoOfferedNow: () => Promise.resolve(false),
}));
vi.mock("@/components/upgrade-sheet", () => ({
  UpgradeSheet: ({ onClose }: { onClose: () => void }) => (
    <button data-testid="upgrade-sheet" onClick={onClose}>
      upgrade
    </button>
  ),
}));

import { ProfileSheet, limitHint } from "./chat/profile-sheet";
import { ForgotPinFlow } from "./forgot-pin-flow";

const USER = {
  phone: "8030000901",
  fullName: "ADA OBI",
  onboardingComplete: true,
} as unknown as PublicUser;

function show(extra: Partial<Parameters<typeof ProfileSheet>[0]> = {}) {
  const onOpen = vi.fn();
  const onSettings = vi.fn();
  render(
    <ProfileSheet
      menu
      setMenu={() => {}}
      profileFull
      setProfileFull={() => {}}
      user={USER}
      onOpen={onOpen}
      confirmClear={false}
      setConfirmClear={() => {}}
      onClearChat={() => {}}
      confirmLogout={false}
      setConfirmLogout={() => {}}
      loggingOut={false}
      onLogout={() => {}}
      onSettings={onSettings}
      {...extra}
    />,
  );
  return { onOpen, onSettings };
}

beforeEach(() => {
  perTransferKobo = 3_000_000;
  limitsFail = false;
  localStorage.clear();
});
afterEach(cleanup);

describe("limitHint", () => {
  it("names the level in customers' words", () => {
    expect(limitHint(3_000_000)).toBe("Basic · ₦30,000");
    expect(limitHint(10_000_000)).toBe("Standard · ₦100,000");
    expect(limitHint(null)).toBe("Full");
  });
});

describe("profile menu", () => {
  it("is grouped Money, Payments, Security, App — in that order", () => {
    show();
    const groups = screen.getAllByRole("region").map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Money", "Payments", "Security", "App"]);
    const money = within(screen.getByRole("region", { name: "Money" }));
    expect(money.getByText("Account & funding")).toBeTruthy();
    expect(money.getByText("Limits")).toBeTruthy();
    expect(money.getByText("Activity & receipts")).toBeTruthy();
    const payments = within(screen.getByRole("region", { name: "Payments" }));
    for (const label of [
      "Beneficiaries",
      "Scheduled payments",
      "Recurring top-ups",
      "Payment requests",
    ])
      expect(payments.getByText(label)).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Security" })).getByText(
        "Security, PIN & app lock",
      ),
    ).toBeTruthy();
    const app = within(screen.getByRole("region", { name: "App" }));
    expect(app.getByText("Alerts & notifications")).toBeTruthy();
    expect(app.getByText("Clear chat")).toBeTruthy();
  });

  it("puts Help & support and Log out last", () => {
    show();
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.textContent?.trim() ?? "")
      .filter(Boolean);
    expect(labels.slice(-2)).toEqual(["Help & support", "Log out"]);
    // Neither sits inside a titled group.
    for (const region of screen.getAllByRole("region")) {
      expect(within(region).queryByText("Log out")).toBeNull();
      expect(within(region).queryByText("Help & support")).toBeNull();
    }
  });

  it("shows the level on the Limits row and opens the upgrade screen", async () => {
    show();
    expect(await screen.findByText("Basic · ₦30,000")).toBeTruthy();
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
    fireEvent.click(screen.getByText("Limits"));
    expect(await screen.findByTestId("upgrade-sheet")).toBeTruthy();
    fireEvent.click(screen.getByTestId("upgrade-sheet"));
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
  });

  it("hands Limits to the host when it wants to open the screen itself", async () => {
    perTransferKobo = null;
    const onLimits = vi.fn();
    show({ onLimits });
    expect(await screen.findByText("Full")).toBeTruthy();
    fireEvent.click(screen.getByText("Limits"));
    expect(onLimits).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
  });

  it("keeps the Limits row working when the level cannot be read", async () => {
    limitsFail = true;
    show();
    fireEvent.click(screen.getByText("Limits"));
    expect(await screen.findByTestId("upgrade-sheet")).toBeTruthy();
  });

  it("routes rows to their screens", () => {
    const { onOpen, onSettings } = show();
    fireEvent.click(screen.getByText("Security, PIN & app lock"));
    expect(onSettings).toHaveBeenCalledWith("security");
    fireEvent.click(screen.getByText("Help & support"));
    expect(onOpen).toHaveBeenCalledWith("support");
    fireEvent.click(screen.getByText("Scheduled payments"));
    expect(onOpen).toHaveBeenCalledWith("scheduled");
  });
});

describe("forgot PIN", () => {
  it("says what a reset costs on the first screen, signed out", () => {
    render(<ForgotPinFlow onCancel={() => {}} onDone={() => {}} />);
    const cost = screen.getByTestId("reset-cost").textContent ?? "";
    expect(cost).toMatch(/NIN and BVN/);
    expect(cost).toMatch(/24 hours/);
  });

  it("says the same in Settings, where it starts at the NIN", () => {
    render(
      <ForgotPinFlow
        onCancel={() => {}}
        onDone={() => {}}
        signedIn={{ reset: () => Promise.resolve({ message: "done" }) as never }}
      />,
    );
    expect(screen.getByTestId("reset-cost").textContent).toMatch(/24 hours/);
  });
});
