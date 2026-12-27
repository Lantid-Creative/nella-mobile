import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __resetLaunchForTests,
  applyLabel,
  launchPath,
  lastSide,
  phoneKey,
  rememberSide,
  sideTitle,
  switcherEntries,
  takeLaunch,
} from "./account-side";
import { readPublicUser } from "./api";
import { readBizHome, type BizHome } from "./business-api";

const PERSONAL = readPublicUser({
  phone: "2348031234567",
  fullName: "Ada Obi",
  tier: 2,
  status: "ACTIVE",
  accountNumber: "1000000001",
  onboardingComplete: true,
  hasPersonal: true,
  businesses: 2,
});
const BUSINESS_ONLY = readPublicUser({
  phone: "2348091234567",
  fullName: "Tunde Ade",
  tier: 0,
  status: "ACTIVE",
  accountNumber: null,
  hasPersonal: false,
  businesses: 1,
});

const home = (over: Partial<BizHome> = {}): BizHome => ({
  ...readBizHome({
    ok: true,
    seats: [
      {
        businessId: "b1",
        name: "Ada Kitchen",
        role: "Owner",
        phone: "2348031234567",
        linked: false,
        trusted: true,
      },
      {
        businessId: "b2",
        name: "Obi Pharmacy",
        role: "Manager",
        phone: "2348051234567",
        linked: true,
        trusted: false,
      },
    ],
    trusted: true,
    links: [
      {
        phone: "2348051234567",
        how: "code",
        linkedAt: "2026-12-27T09:00:00.000Z",
        trusted: false,
        businesses: 1,
      },
    ],
    hasPersonal: true,
    notice: null,
    canApply: false,
    personalVerified: true,
    application: null,
  }),
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  __resetLaunchForTests();
});
afterEach(() => localStorage.clear());

describe("last side per phone", () => {
  it("reads any shape of the same number", () => {
    expect(phoneKey("2348031234567")).toBe("8031234567");
    expect(phoneKey("08031234567")).toBe("8031234567");
    expect(phoneKey("803 123 4567")).toBe("8031234567");
    expect(phoneKey("12345")).toBeNull();
  });

  it("remembers the side and the business, per number", () => {
    expect(lastSide("2348031234567")).toBeNull();
    rememberSide("2348031234567", "business", "b2");
    expect(lastSide("08031234567")).toEqual({ side: "business", businessId: "b2" });
    rememberSide("2348031234567", "personal");
    // The business stays known for next time the business side opens.
    expect(lastSide("2348031234567")).toEqual({ side: "personal", businessId: "b2" });
    rememberSide("2348031234567", "business");
    expect(lastSide("2348031234567")).toEqual({ side: "business", businessId: "b2" });
    expect(lastSide("2348091234567")).toBeNull();
  });

  it("survives junk in storage and keeps only a few numbers", () => {
    localStorage.setItem("nella.side.v1", "{not json");
    expect(lastSide("2348031234567")).toBeNull();
    localStorage.setItem(
      "nella.side.v1",
      JSON.stringify({ "8031234567": { side: "sideways" }, junk: { side: "business" } }),
    );
    expect(lastSide("2348031234567")).toBeNull();
    for (let i = 0; i < 12; i += 1)
      rememberSide(`080312345${String(i).padStart(2, "0")}`, "business", "b1", i);
    const kept = Object.keys(JSON.parse(localStorage.getItem("nella.side.v1") || "{}") as object);
    expect(kept).toHaveLength(8);
    expect(lastSide("08031234511")).not.toBeNull();
    expect(lastSide("08031234500")).toBeNull();
  });
});

describe("where a launch goes", () => {
  it("signed out → sign-in; business-only → business; else the side used last", () => {
    expect(launchPath(null)).toBe("/auth");
    expect(launchPath(BUSINESS_ONLY)).toBe("/business");
    expect(launchPath(BUSINESS_ONLY, { side: "personal", businessId: null })).toBe("/business");
    expect(launchPath(PERSONAL)).toBe("/chat");
    rememberSide(PERSONAL.phone, "business", "b1");
    expect(launchPath(PERSONAL)).toBe("/business");
    rememberSide(PERSONAL.phone, "personal");
    expect(launchPath(PERSONAL)).toBe("/chat");
  });

  it("an older server's user (no hasPersonal) is a personal one", () => {
    expect(launchPath(readPublicUser({ phone: "2348031234567" }))).toBe("/chat");
  });

  it("decides once per launch", () => {
    expect(takeLaunch()).toBe(true);
    expect(takeLaunch()).toBe(false);
  });
});

describe("the switcher list", () => {
  const kinds = (e: ReturnType<typeof switcherEntries>) => e.map((x) => x.kind);

  it("both sides: Personal first, each business, add a number", () => {
    const list = switcherEntries({
      hasPersonal: true,
      home: home(),
      current: { side: "personal" },
    });
    expect(kinds(list)).toEqual(["personal", "business", "business", "add-number"]);
    expect(list[0]).toEqual({ kind: "personal", active: true });
    expect(list[1]).toMatchObject({
      businessId: "b1",
      needsCode: false,
      linkedPhone: null,
      active: false,
    });
    // From a linked number, not confirmed on this phone yet.
    expect(list[2]).toMatchObject({
      businessId: "b2",
      needsCode: true,
      linkedPhone: "2348051234567",
    });
  });

  it("marks the open business", () => {
    const list = switcherEntries({
      hasPersonal: true,
      home: home(),
      current: { side: "business", businessId: "b1" },
    });
    expect(list[0]).toEqual({ kind: "personal", active: false });
    expect(list[1]).toMatchObject({ businessId: "b1", active: true });
  });

  it("personal only: add a number and apply", () => {
    const list = switcherEntries({
      hasPersonal: true,
      home: home({ seats: [], links: [], canApply: true }),
      current: { side: "personal" },
    });
    expect(kinds(list)).toEqual(["personal", "add-number", "apply"]);
    expect(list[2]).toEqual({
      kind: "apply",
      label: "Apply for a business account",
      inReview: false,
    });
  });

  it("business-only: businesses, add a number, then open or link a personal account", () => {
    const list = switcherEntries({
      hasPersonal: false,
      home: home({ seats: [home().seats[0]!], canApply: true }),
      current: { side: "business", businessId: "b1" },
    });
    // canApply is the server's word, but applying needs a personal account first.
    expect(kinds(list)).toEqual(["business", "add-number", "open-personal", "link-personal"]);
  });

  it("not loaded (older server, offline): one door to the business side", () => {
    expect(
      kinds(switcherEntries({ hasPersonal: true, home: null, current: { side: "personal" } })),
    ).toEqual(["personal", "business-home"]);
    expect(
      kinds(switcherEntries({ hasPersonal: false, home: null, current: { side: "business" } })),
    ).toEqual(["open-personal", "link-personal"]);
  });

  it("an older server's seats (no per-seat trust) follow the number's trust", () => {
    const old = readBizHome({
      seats: [{ businessId: "b1", name: "Ada Kitchen", role: "Owner" }],
      trusted: false,
    });
    expect(old.links).toEqual([]);
    expect(old.hasPersonal).toBe(true);
    const list = switcherEntries({ hasPersonal: true, home: old, current: { side: "personal" } });
    expect(list[1]).toMatchObject({ kind: "business", needsCode: true });
  });

  it("names the application by where it stands", () => {
    expect(applyLabel(home({ canApply: true }))?.label).toBe("Apply for a business account");
    expect(
      applyLabel(
        home({ canApply: true, application: { status: "DRAFT" } as BizHome["application"] }),
      )?.label,
    ).toBe("Continue your business application");
    expect(
      applyLabel(
        home({ canApply: false, application: { status: "PENDING_KYB" } as BizHome["application"] }),
      ),
    ).toEqual({ label: "Your business application", inReview: true });
    expect(applyLabel(home({ canApply: false }))).toBeNull();
  });

  it("titles the switcher button", () => {
    expect(sideTitle({ side: "personal" }, home())).toBe("Personal");
    expect(sideTitle({ side: "business", businessId: "b2" }, home())).toBe("Obi Pharmacy");
    expect(sideTitle({ side: "business", businessId: "zz" }, null)).toBe("Nella for Business");
  });
});
