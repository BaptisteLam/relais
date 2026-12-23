import { beforeEach, describe, expect, it } from "vitest";
import {
  createKey, createProject, createSession, deleteUser, endSession, listKeys, ownedProject, projectForKey, refundUsage,
  revokeKey, SESSION_MS, takeUsage, upsertUser, usage, userForSession, type User,
} from "../worker/db.ts";
import { memoryD1 } from "./d1.ts";

const NOW = Date.UTC(2026, 11, 23);
const person = (githubId: number) => ({ githubId, login: `user${githubId}`, name: null, email: null, avatar: null });

describe("accounts", () => {
  let db: ReturnType<typeof memoryD1>;
  let ada: User;
  let bob: User;
  beforeEach(async () => {
    db = memoryD1();
    ada = await upsertUser(db, person(1), NOW);
    bob = await upsertUser(db, person(2), NOW);
  });

  it("keeps one account per GitHub id, even after a rename", async () => {
    const again = await upsertUser(db, { ...person(1), login: "ada" }, NOW + 1);
    expect(again).toMatchObject({ id: ada.id, login: "ada", createdAt: NOW });
  });

  it("ends a session on sign-out and at its expiry", async () => {
    const token = await createSession(db, ada.id, NOW);
    expect((await userForSession(db, token, NOW))?.id).toBe(ada.id);
    expect(await userForSession(db, token, NOW + SESSION_MS)).toBeNull();
    await endSession(db, token);
    expect(await userForSession(db, token, NOW)).toBeNull();
  });

  it("never stores a session token or an API key", async () => {
    const token = await createSession(db, ada.id, NOW);
    const project = await createProject(db, ada, "Shop", NOW);
    const key = await createKey(db, project!.id, "Server", NOW);
    expect(db.dump()).not.toContain(token);
    expect(db.dump()).not.toContain(key!.secret);
  });

  it("stops at the plan's number of projects", async () => {
    expect(await createProject(db, ada, "One", NOW)).not.toBeNull();
    expect(await createProject(db, ada, "Two", NOW)).not.toBeNull();
    expect(await createProject(db, ada, "Three", NOW)).toBeNull();
    expect(await createProject(db, bob, "One", NOW)).not.toBeNull();
  });

  it("hides a project from every other account", async () => {
    const project = (await createProject(db, ada, "Shop", NOW))!;
    expect(await ownedProject(db, ada.id, project.id)).toMatchObject({ name: "Shop" });
    expect(await ownedProject(db, bob.id, project.id)).toBeNull();
  });

  it("only revokes a key through its own project", async () => {
    const mine = (await createProject(db, ada, "Shop", NOW))!;
    const other = (await createProject(db, bob, "Other", NOW))!;
    const { key, secret } = (await createKey(db, mine.id, "Server", NOW))!;
    expect(await revokeKey(db, other.id, key.id)).toBe(false);
    expect(await projectForKey(db, secret)).toMatchObject({ projectId: mine.id, userId: ada.id, plan: "free" });
    expect(await revokeKey(db, mine.id, key.id)).toBe(true);
    expect(await projectForKey(db, secret)).toBeNull();
    expect(await listKeys(db, mine.id)).toEqual([]);
  });

  it("stops at the monthly quota and starts again next month", async () => {
    for (let i = 0; i < 10_000; i++) if (!(await takeUsage(db, ada.id, "free", NOW))) throw new Error(`refused at ${i}`);
    expect(await takeUsage(db, ada.id, "free", NOW)).toBe(false);
    expect(await usage(db, ada.id, NOW)).toBe(10_000);
    await refundUsage(db, ada.id, NOW);
    expect(await takeUsage(db, ada.id, "free", NOW)).toBe(true);
    expect(await takeUsage(db, ada.id, "free", Date.UTC(2027, 0, 1))).toBe(true);
  });

  it("removes everything with the account", async () => {
    await createSession(db, ada.id, NOW);
    const project = (await createProject(db, ada, "Shop", NOW))!;
    const { secret } = (await createKey(db, project.id, "Server", NOW))!;
    await takeUsage(db, ada.id, "free", NOW);
    await deleteUser(db, ada.id);
    expect(await projectForKey(db, secret)).toBeNull();
    expect(db.dump()).not.toContain(ada.id);
  });
});
