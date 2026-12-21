import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ExecuteResult, type ReceiptPreview } from "./api";
import {
  PENDING_BLOCK_MS,
  blockingPending,
  executeSafely,
  interpretExecute,
  readPending,
  reconcilePending,
  type ReconcileDeps,
} from "./payment-reconcile";

const input = {
  kind: "transfer" as const,
  reference: "NLMREF1",
  pin: "1234",
  phone: "2348012345678",
};
const offline = () => new ApiError(0, "timeout", "too long");
const receiptWith = (status: string): ReceiptPreview => ({
  title: "MONEY SENT",
  amount: 5000,
  amountMinor: 500_000,
  rows: [["Status", status]],
});

function deps(overrides: Partial<ReconcileDeps>): Partial<ReconcileDeps> {
  return { sleep: () => Promise.resolve(), now: () => 1_000_000, ...overrides };
}

beforeEach(() => localStorage.clear());

describe("interpretExecute", () => {
  it.each<[ExecuteResult, string]>([
    [{ ok: true, message: "Sent" }, "done"],
    [{ ok: false, code: "already_processed", status: "SENT", message: "" }, "done"],
    [{ ok: false, code: "already_processed", status: "SUCCESS", message: "" }, "done"],
    [{ ok: false, code: "already_processed", status: "UNKNOWN", message: "" }, "processing"],
    [{ ok: false, code: "already_processed", status: "PROCESSING", message: "" }, "processing"],
    [{ ok: false, code: "already_processed", status: "FAILED", message: "" }, "failed"],
    [{ ok: false, message: "Wrong PIN", retryable: true }, "failed"],
    [{ ok: false, code: "expired", message: "Expired" }, "failed"],
  ])("%o → %s", (result, state) => {
    expect(interpretExecute(result).state).toBe(state);
  });

  it("only a retryable refusal keeps the quote for another PIN", () => {
    expect(interpretExecute({ ok: false, message: "Wrong PIN", retryable: true })).toMatchObject({
      retryable: true,
    });
    expect(interpretExecute({ ok: false, code: "no_pending", message: "x" })).toMatchObject({
      retryable: false,
    });
  });
});

describe("executeSafely", () => {
  it("a clean success clears the pending record", async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, message: "Sent ₦5,000" });
    const outcome = await executeSafely(input, { deps: deps({ execute }) });
    expect(outcome).toEqual({ state: "done", message: "Sent ₦5,000" });
    expect(readPending()).toBeNull();
  });

  it("a lost answer is checked with the SAME reference and never pays twice", async () => {
    const execute = vi.fn().mockRejectedValueOnce(offline()).mockResolvedValueOnce({
      ok: false,
      code: "already_processed",
      status: "SENT",
      message: "Already sent",
    });
    const receipt = vi.fn().mockResolvedValue(receiptWith("PENDING"));
    const onChecking = vi.fn();
    const outcome = await executeSafely(input, { onChecking, deps: deps({ execute, receipt }) });
    expect(onChecking).toHaveBeenCalledTimes(1);
    expect(outcome.state).toBe("done");
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls.every(([, , ref]) => ref === "NLMREF1")).toBe(true);
    expect(readPending()).toBeNull();
  });

  it("a completed receipt settles it without another execute", async () => {
    const execute = vi.fn().mockRejectedValueOnce(offline());
    const receipt = vi.fn().mockResolvedValue(receiptWith("COMPLETED"));
    const outcome = await executeSafely(input, { deps: deps({ execute, receipt }) });
    expect(outcome.state).toBe("done");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("still being confirmed: keeps the record and blocks a fresh quote", async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(offline())
      .mockResolvedValue({ ok: false, code: "already_processed", status: "UNKNOWN", message: "" });
    const receipt = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "none"));
    const outcome = await executeSafely(input, { deps: deps({ execute, receipt }) });
    expect(outcome.state).toBe("processing");
    expect(readPending()?.reference).toBe("NLMREF1");
    expect(blockingPending(input.phone, 1_000_000 + 60_000)?.reference).toBe("NLMREF1");
  });

  it("no answer at all after every check: unknown, record kept", async () => {
    const execute = vi.fn().mockRejectedValue(offline());
    const receipt = vi.fn().mockRejectedValue(offline());
    const outcome = await executeSafely(input, { deps: deps({ execute, receipt }) });
    expect(outcome.state).toBe("unknown");
    expect(execute).toHaveBeenCalledTimes(4);
    expect(readPending()?.reference).toBe("NLMREF1");
  });

  it("a server refusal (4xx) is final and clears the record", async () => {
    const execute = vi
      .fn()
      .mockRejectedValue(new ApiError(400, "invalid_pin", "Your PIN is 4 digits."));
    const outcome = await executeSafely(input, { deps: deps({ execute }) });
    expect(outcome).toMatchObject({ state: "failed", message: "Your PIN is 4 digits." });
    expect(readPending()).toBeNull();
  });

  it("the server saying the reference was not processed allows a fresh quote", async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(offline())
      .mockResolvedValueOnce({ ok: false, code: "expired", message: "That approval expired." });
    const receipt = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "none"));
    const outcome = await executeSafely(input, { deps: deps({ execute, receipt }) });
    expect(outcome).toMatchObject({ state: "failed", retryable: false });
    expect(blockingPending(input.phone)).toBeNull();
  });
});

describe("reconcilePending (after a restart)", () => {
  const record = {
    kind: "bill" as const,
    reference: "NLBREF2",
    startedAt: 1_000_000,
    phone: "2348012345678",
  };

  it("settles from the receipt", async () => {
    localStorage.setItem("nella.pending-payment.v1", JSON.stringify(record));
    const settled = await reconcilePending(record.phone, {
      deps: deps({ receipt: vi.fn().mockResolvedValue(receiptWith("COMPLETED")) }),
    });
    expect(settled?.outcome.state).toBe("done");
    expect(readPending()).toBeNull();
  });

  it("stays quiet while the receipt is not final", async () => {
    localStorage.setItem("nella.pending-payment.v1", JSON.stringify(record));
    const settled = await reconcilePending(record.phone, {
      deps: deps({ receipt: vi.fn().mockRejectedValue(offline()) }),
    });
    expect(settled).toBeNull();
    expect(readPending()?.reference).toBe("NLBREF2");
  });

  it("gives up blocking after the window and points to Activity", async () => {
    localStorage.setItem("nella.pending-payment.v1", JSON.stringify(record));
    const settled = await reconcilePending(record.phone, {
      deps: deps({
        receipt: vi.fn().mockResolvedValue(receiptWith("PENDING")),
        now: () => record.startedAt + PENDING_BLOCK_MS + 1,
      }),
    });
    expect(settled?.outcome.state).toBe("unknown");
    expect(settled?.outcome.message).toMatch(/Activity/);
    expect(readPending()).toBeNull();
  });

  it("ignores another customer's record", async () => {
    localStorage.setItem("nella.pending-payment.v1", JSON.stringify(record));
    expect(await reconcilePending("2348099999999", { deps: deps({}) })).toBeNull();
    expect(readPending()).toBeNull();
  });
});
