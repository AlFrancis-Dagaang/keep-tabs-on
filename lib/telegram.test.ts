import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { telegramAuth } from "./telegram";

const withHeader = (value?: string) => new Request("http://x/api/telegram", { method: "POST", headers: value ? { "x-telegram-bot-api-secret-token": value } : {} });

describe("telegramAuth", () => {
  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "s3cret";
    process.env.TELEGRAM_BOT_TOKEN = "token";
    process.env.TELEGRAM_OWNER_ID = "6321405271";
    process.env.INGEST_USER_ID = "user-1";
  });
  afterEach(() => {
    for (const name of ["TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_BOT_TOKEN", "TELEGRAM_OWNER_ID", "INGEST_USER_ID"]) delete process.env[name];
  });

  it("returns the owner for the right secret", () => {
    expect(telegramAuth(withHeader("s3cret"))).toEqual({ userId: "user-1", ownerId: 6321405271 });
  });

  it("answers 401 for a wrong, longer or missing secret", () => {
    for (const header of ["wrong", "s3cret-and-more", "", undefined]) {
      const result = telegramAuth(withHeader(header));
      expect(result).toBeInstanceOf(Response);
      expect((result as Response).status).toBe(401);
    }
  });

  it("answers 503 when any of the four values is unset or the owner id is not a number", () => {
    for (const name of ["TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_BOT_TOKEN", "TELEGRAM_OWNER_ID", "INGEST_USER_ID"]) {
      const kept = process.env[name];
      delete process.env[name];
      expect((telegramAuth(withHeader("s3cret")) as Response).status).toBe(503);
      process.env[name] = kept;
    }
    process.env.TELEGRAM_OWNER_ID = "abc";
    expect((telegramAuth(withHeader("s3cret")) as Response).status).toBe(503);
  });
});
