import { describe, expect, it } from "vitest";
import { createSessionToken, hashSessionToken, hasRole, isSameOrigin } from "./auth-core";
import { credentialsSchema, requirementCreateSchema } from "./schemas";

describe("session token helpers", () => {
  it("creates distinct URL-safe tokens and stores a one-way digest", () => {
    const first = createSessionToken();
    const second = createSessionToken();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(hashSessionToken(first)).not.toBe(first);
    expect(hashSessionToken(first)).toHaveLength(64);
    expect(hashSessionToken(first)).toBe(hashSessionToken(first));
  });
});

describe("role checks", () => {
  it("allows admins basic user access but reserves admin operations", () => {
    expect(hasRole("ADMIN", "USER")).toBe(true);
    expect(hasRole("USER", "ADMIN")).toBe(false);
    expect(hasRole("ADMIN", "ADMIN")).toBe(true);
  });
});

describe("request validation", () => {
  it("normalizes email and rejects passwords that bcrypt would truncate", () => {
    expect(credentialsSchema.parse({ email: "USER@Example.com", password: "correct horse!" }).email)
      .toBe("user@example.com");
    expect(credentialsSchema.safeParse({ email: "user@example.com", password: "é".repeat(37) }).success)
      .toBe(false);
  });

  it("rejects empty or oversized requirement titles", () => {
    expect(requirementCreateSchema.safeParse({ title: " " }).success).toBe(false);
    expect(requirementCreateSchema.safeParse({ title: "A useful requirement" }).success).toBe(true);
    expect(requirementCreateSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
  });
});


describe("same-origin request protection", () => {
  it("accepts the exact origin of the active deployment alias", () => {
    const request = new Request("https://frontier-ai-app-factory-leonardonardi46-creator.vercel.app/api/auth/login", {
      method: "POST",
      headers: { origin: "https://frontier-ai-app-factory-leonardonardi46-creator.vercel.app" },
    });
    expect(isSameOrigin(request)).toBe(true);
  });

  it("rejects cross-origin browser mutations", () => {
    const request = new Request("https://frontier-ai-app-factory.vercel.app/api/auth/login", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    });
    expect(isSameOrigin(request)).toBe(false);
  });

  it("rejects malformed origins and permits non-browser requests without Origin", () => {
    expect(isSameOrigin(new Request("https://frontier.example/api/auth/login", { headers: { origin: "not a url" } }))).toBe(false);
    expect(isSameOrigin(new Request("https://frontier.example/api/auth/login"))).toBe(true);
  });
});


describe("configured same-origin protection", () => {
  it("accepts the explicitly configured application origin behind a local proxy", () => {
    const previous = process.env.APP_URL;
    process.env.APP_URL = "http://127.0.0.1:31000";
    try {
      const request = new Request("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { origin: "http://127.0.0.1:31000" },
      });
      expect(isSameOrigin(request)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = previous;
    }
  });
});
