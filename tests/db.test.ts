import { beforeEach, describe, expect, it } from "vitest";
import {
  agentForToken, createToken, diagnosesUsed, listTokens, refundDiagnosis, revokeToken, takeDiagnosis,
  acceptInvite, accessibleProjects, createInvite, INVITE_MS, inviteOwner, listMembers, removeMember, savePlan, setCustomer,
  createKey, createProject, createSession, deleteUser, endSession, listKeys, accessProject, projectForKey, refundUsage,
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
    expect(await accessProject(db, ada.id, project.id)).toMatchObject({ name: "Shop" });
    expect(await accessProject(db, bob.id, project.id)).toBeNull();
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

  it("counts AI diagnoses apart from events", async () => {
    await takeUsage(db, ada.id, "free", NOW);
    for (let i = 0; i < 10; i++) expect(await takeDiagnosis(db, ada.id, "free", NOW)).toBe(true);
    expect(await takeDiagnosis(db, ada.id, "free", NOW)).toBe(false);
    await refundDiagnosis(db, ada.id, NOW);
    expect([await diagnosesUsed(db, ada.id, NOW), await usage(db, ada.id, NOW)]).toEqual([9, 1]);
    expect(await takeDiagnosis(db, bob.id, "free", NOW)).toBe(true);
    expect(await usage(db, bob.id, NOW)).toBe(0);
  });

  it("knows whose access token it is until it is revoked, and never stores it", async () => {
    const { token, secret } = (await createToken(db, ada.id, "Claude Code", NOW))!;
    expect(await agentForToken(db, secret, NOW + 5)).toEqual({ userId: ada.id, tokenId: token.id, name: "Claude Code" });
    expect((await listTokens(db, ada.id))[0]!.usedAt).toBe(NOW + 5);
    expect(db.dump()).not.toContain(secret);
    expect(await projectForKey(db, secret)).toBeNull();
    expect(await revokeToken(db, bob.id, token.id)).toBe(false);
    expect(await revokeToken(db, ada.id, token.id)).toBe(true);
    expect(await agentForToken(db, secret, NOW)).toBeNull();
    for (let i = 0; i < 10; i++) expect(await createToken(db, ada.id, "x", NOW)).not.toBeNull();
    expect(await createToken(db, ada.id, "x", NOW)).toBeNull();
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

  const plan = (id: "free" | "pro" | "team") => ({ plan: id, status: null, endsAt: null });
  const withTeam = async () => {
    await setCustomer(db, ada.id, "cus_ada");
    await savePlan(db, "cus_ada", plan("team"), NOW);
    return (await createProject(db, { ...ada, plan: "team" }, "Shop", NOW))!;
  };

  it("never lets an older read of Stripe overwrite a newer one", async () => {
    await setCustomer(db, ada.id, "cus_ada");
    expect(await savePlan(db, "cus_ada", plan("team"), NOW + 10)).toEqual({ id: ada.id });
    expect(await savePlan(db, "cus_ada", plan("pro"), NOW + 5)).toBeNull();
    expect(await savePlan(db, "cus_nobody", plan("pro"), NOW + 20)).toBeNull();
    expect((await upsertUser(db, person(1), NOW)).plan).toBe("team");
    expect((await upsertUser(db, person(2), NOW)).plan).toBe("free");
  });

  it("shares projects with members only while the owner has the Team plan", async () => {
    const shop = await withTeam();
    expect(await acceptInvite(db, (await createInvite(db, ada.id, NOW))!, bob.id, NOW)).toBe(true);
    expect(await accessProject(db, bob.id, shop.id)).toMatchObject({ owner: "user1", ownerId: ada.id, ownerPlan: "team" });
    expect(await accessProject(db, ada.id, shop.id)).toMatchObject({ owner: null });
    expect(await accessibleProjects(db, bob.id)).toHaveLength(1);
    await savePlan(db, "cus_ada", plan("pro"), NOW + 1);
    expect(await accessProject(db, bob.id, shop.id)).toBeNull();
    expect(await accessibleProjects(db, bob.id)).toEqual([]);
    await savePlan(db, "cus_ada", plan("team"), NOW + 2);
    await removeMember(db, ada.id, bob.id);
    expect(await accessProject(db, bob.id, shop.id)).toBeNull();
  });

  it("uses an invite once, before it expires, and never on its own team", async () => {
    await withTeam();
    const cleo = await upsertUser(db, person(3), NOW);
    const token = (await createInvite(db, ada.id, NOW))!;
    expect(db.dump()).not.toContain(token);
    expect(await acceptInvite(db, token, ada.id, NOW)).toBe(false);
    expect(await inviteOwner(db, token, NOW + INVITE_MS)).toBeNull();
    expect(await acceptInvite(db, token, bob.id, NOW + INVITE_MS)).toBe(false);
    expect(await acceptInvite(db, token, bob.id, NOW)).toBe(true);
    expect(await acceptInvite(db, token, cleo.id, NOW)).toBe(false);
  });

  it("stops at ten people, owner included", async () => {
    await withTeam();
    const joined: boolean[] = [];
    for (let i = 10; i < 20; i++) {
      const user = await upsertUser(db, person(i), NOW);
      joined.push(await acceptInvite(db, (await createInvite(db, ada.id, NOW))!, user.id, NOW));
    }
    expect(joined.filter(Boolean)).toHaveLength(9);
    expect(await listMembers(db, ada.id)).toHaveLength(9);
  });
});
