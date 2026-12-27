import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  OpenPersonalRefusal,
  businessSignInProblem,
  linkNumberProblem,
  linkPersonalProblem,
  openPersonalProblem,
} from "./business-signin";

const err = (status: number, code: string, message = "") => new ApiError(status, code, message);

describe("business sign-in refusals", () => {
  it("sends people with a personal account or a PIN back to log in", () => {
    for (const code of ["has_personal", "has_pin"]) {
      const p = businessSignInProblem(err(409, code, "x"));
      expect(p.action).toBe("login");
      expect(p.step).toBe("phone");
      expect(p.message).toMatch(/Log in with your phone number/);
    }
  });

  it("uses the server's words for a merged number and a business not ready", () => {
    const merged = businessSignInProblem(
      err(409, "merged", "This number's businesses were added to another Nella account."),
    );
    expect(merged).toMatchObject({ action: "login", step: "phone" });
    expect(merged.message).toBe("This number's businesses were added to another Nella account.");
    const notReady = businessSignInProblem(
      err(422, "business_not_ready", "Your business is under review."),
    );
    expect(notReady).toMatchObject({ message: "Your business is under review.", action: null });
  });

  it("offers a personal account when the number has no business", () => {
    const p = businessSignInProblem(err(404, "no_business", "…"));
    expect(p).toMatchObject({ action: "signup", step: "phone" });
    expect(p.message).toMatch(/open a personal Nella account first/);
  });

  it("puts each problem on its step", () => {
    expect(businessSignInProblem(err(400, "invalid_phone")).step).toBe("phone");
    expect(businessSignInProblem(err(422, "invalid_code", "That code is wrong.")).step).toBe(
      "code",
    );
    expect(businessSignInProblem(err(422, "invalid_code", "That code is wrong.")).message).toBe(
      "That code is wrong.",
    );
    expect(businessSignInProblem(err(400, "invalid_pin")).step).toBe("pin");
    expect(
      businessSignInProblem(
        err(422, "weak_pin", "Choose another PIN — all four digits are the same."),
      ),
    ).toMatchObject({ step: "pin", message: "Choose another PIN — all four digits are the same." });
    expect(businessSignInProblem(err(401, "invalid_token"))).toMatchObject({
      step: "phone",
      action: "restart",
    });
    expect(businessSignInProblem(err(400, "invalid_device")).action).toBe("restart");
  });

  it("never shows an internal word, and explains offline and server trouble", () => {
    expect(businessSignInProblem(err(429, "rate_limited", "rails")).message).toMatch(
      /lot of tries/,
    );
    expect(businessSignInProblem(err(0, "offline", "You’re offline.")).message).toBe(
      "You’re offline.",
    );
    expect(businessSignInProblem(err(500, "server_error", "boom")).message).toMatch(/our side/);
    expect(businessSignInProblem(new Error("x")).message).toMatch(/Couldn’t reach Nella/);
  });
});

describe("open a personal account refusals", () => {
  it("a wrong or locked PIN goes back to the PIN", () => {
    expect(openPersonalProblem(err(401, "wrong_pin", "Wrong PIN. Try again."))).toMatchObject({
      step: "pin",
      message: "Wrong PIN. Try again.",
    });
    expect(openPersonalProblem(err(423, "locked", "Too many wrong PINs.")).step).toBe("pin");
  });

  it("the sign-up's own codes land on their question", () => {
    expect(openPersonalProblem(new OpenPersonalRefusal("invalid_nin", "")).step).toBe("nin");
    expect(openPersonalProblem(new OpenPersonalRefusal("dob_mismatch", "")).step).toBe("dob");
    expect(openPersonalProblem(new OpenPersonalRefusal("bvn_in_use", "")).step).toBe("bvn");
    expect(openPersonalProblem(new OpenPersonalRefusal("invalid_referral", "")).step).toBe(
      "referral",
    );
    // A PIN the bank's rules call weak: choose a new one.
    const weak = openPersonalProblem(new OpenPersonalRefusal("weak_pin", "", "pin"));
    expect(weak.step).toBe("newPin");
    expect(weak.message).toMatch(/Choose a new one/);
    // Unknown code: the server's words, staying put.
    expect(
      openPersonalProblem(new OpenPersonalRefusal("not_opened", "The bank said no for now.")),
    ).toMatchObject({
      step: null,
      message: "The bank said no for now.",
    });
  });

  it("already personal is not an error", () => {
    expect(openPersonalProblem(err(409, "has_personal", "x")).alreadyPersonal).toBe(true);
  });
});

describe("linking", () => {
  it("another business number", () => {
    expect(
      linkNumberProblem(err(409, "same_number", "That is the number you signed in with.")),
    ).toMatchObject({
      step: "phone",
      message: "That's the number you're signed in with. Enter the business's other number.",
    });
    expect(linkNumberProblem(err(422, "invalid_code", "Wrong code.")).step).toBe("code");
    expect(
      linkNumberProblem(
        err(409, "too_many_links", "You can add up to 10 business numbers. Remove one first."),
      ),
    ).toMatchObject({
      step: "phone",
      message: "You can add up to 10 business numbers. Remove one first.",
    });
    expect(linkNumberProblem(err(429, "too_many", "rails")).message).toMatch(/lot of tries/);
  });

  it("my personal account", () => {
    expect(
      linkPersonalProblem(err(401, "invalid_credentials", "Wrong phone number or PIN.")),
    ).toMatch(/Wrong phone number or PIN/);
    expect(
      linkPersonalProblem(err(423, "locked", "Too many wrong PINs. Try again in 30 minutes.")),
    ).toBe("Too many wrong PINs. Try again in 30 minutes.");
    expect(linkPersonalProblem(err(409, "same_number", ""))).toMatch(/number you signed in with/);
  });
});
