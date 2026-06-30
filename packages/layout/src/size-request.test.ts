import { describe, expect, it } from "vitest";
import { normalizeSizeRequest } from "./size-request.js";

describe("normalizeSizeRequest", () => {
  it("keeps legacy requests valid", () => {
    const normalized = normalizeSizeRequest({ w: 120, h: 80, grow: 0, aspect: 1.5 });

    expect(normalized).toMatchObject({
      preferredW: 120,
      preferredH: 80,
      minW: 120,
      minH: 80,
      growX: 0,
      growY: 0,
      policyX: "preferred",
      policyY: "preferred",
      aspect: 1.5,
    });
  });

  it("gives expanding axes a default grow factor without changing preferred size", () => {
    const normalized = normalizeSizeRequest({ w: 100, h: 50, policyX: "expanding" });

    expect(normalized.preferredW).toBe(100);
    expect(normalized.preferredH).toBe(50);
    expect(normalized.growX).toBe(1);
    expect(normalized.policyY).toBe("preferred");
  });

  it("treats fixed policy as preferred-size min and max", () => {
    const normalized = normalizeSizeRequest({ w: 80, h: 40, policyX: "fixed", policyY: "fixed" });

    expect(normalized).toMatchObject({
      preferredW: 80,
      preferredH: 40,
      minW: 80,
      minH: 40,
      maxW: 80,
      maxH: 40,
      growX: 0,
      growY: 0,
    });
  });

  it("normalizes invalid numeric fields to finite positive values", () => {
    const normalized = normalizeSizeRequest({
      w: 0,
      h: Number.NaN,
      minW: -10,
      minH: Number.POSITIVE_INFINITY,
      maxW: 0,
      maxH: Number.NaN,
      grow: Number.POSITIVE_INFINITY,
      aspect: -1,
    });

    expect(normalized.preferredW).toBeGreaterThan(0);
    expect(normalized.preferredH).toBeGreaterThan(0);
    expect(normalized.minW).toBeGreaterThan(0);
    expect(normalized.minH).toBeGreaterThan(0);
    expect(normalized.maxW).toBeUndefined();
    expect(normalized.maxH).toBeUndefined();
    expect(normalized.growX).toBe(0);
    expect(normalized.aspect).toBeUndefined();
  });

  it("resolves conflicting min and max deterministically", () => {
    const normalized = normalizeSizeRequest({ w: 120, h: 80, minW: 180, maxW: 100 });

    expect(normalized.minW).toBe(180);
    expect(normalized.maxW).toBe(180);
    expect(normalized.preferredW).toBe(180);
  });

  it("lets fixed policy override conflicting stretch fields", () => {
    const normalized = normalizeSizeRequest({ w: 120, h: 80, policyX: "fixed", grow: 10, minW: 40, maxW: 400 });

    expect(normalized.minW).toBe(120);
    expect(normalized.maxW).toBe(120);
    expect(normalized.growX).toBe(0);
    expect(normalized.growY).toBe(10);
  });
});
