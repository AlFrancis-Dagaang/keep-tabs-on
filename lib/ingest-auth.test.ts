import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ingestUser } from "./ingest-auth";

const withHeader = (value?: string) => new Request("http://x/api/ingest", { headers: value ? { authorization: value } : {} });

describe("ingestUser", () => {
  beforeEach(() => {
    process.env.INGEST_SECRET = "s3cret";
    process.env.INGEST_USER_ID = "user-1";
  });
  afterEach(() => {
    delete process.env.INGEST_SECRET;
    delete process.env.INGEST_USER_ID;
  });

  it("returns the owner id for the right secret", () => {
    expect(ingestUser(withHeader("Bearer s3cret"))).toBe("user-1");
  });

  it("answers 401 for a wrong, missing, empty or non-Bearer secret", async () => {
    for (const header of ["Bearer wrong", "Bearer s3cret-and-more", undefined, "Bearer ", "s3cret"]) {
      const result = ingestUser(withHeader(header));
      expect(result).toBeInstanceOf(Response);
      expect((result as Response).status).toBe(401);
    }
  });

  it("answers 503 when the secret or the owner id is unset, even for a matching header", () => {
    delete process.env.INGEST_USER_ID;
    expect((ingestUser(withHeader("Bearer s3cret")) as Response).status).toBe(503);
    process.env.INGEST_USER_ID = "user-1";
    delete process.env.INGEST_SECRET;
    expect((ingestUser(withHeader("Bearer "))as Response).status).toBe(503);
  });
});
