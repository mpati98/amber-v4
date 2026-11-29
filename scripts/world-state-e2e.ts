// Kiểm thử tích hợp GET /api/world/state (Môn Khách, sương, Chú Cuội) trên Neon DEV BRANCH (npm run dev phải đang chạy ở :3000).
// Chạy: npx tsx scripts/world-state-e2e.ts — tạo 2 user tạm, gài dữ liệu thẳng vào DB cho Ông Táo / Lái Đò / Cậu Gióng / Bà Chúa Kho /
// Chú Cuội (ở lại); gọi 2 lần (lần 2 newlyUnlocked rỗng), đã mời thì giữ, gọi song song không trùng, cô lập user; rồi XÓA user tạm (cascade).
// Từ chối chạy nếu DB là production. Không in token/URL.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  activityLogs, financeAccounts, financeBudgets, financeCategories, financeTransactions, projects, routineLogs, routines, studyLogs, studySubjects,
  tasks, userCharacters, users,
} from "@/db/schema";
import { signAccessToken } from "@/lib/mobile-auth";
import { addDaysIso } from "@/lib/deadline-alert";
import { monthBoundsOfIso, vnDayStart, vnToday } from "@/lib/vn-time";
import { ENGLISH_SUBJECT_ID, MOVED_IN_ACTION } from "@/lib/world/config";
import { buildWorldState } from "@/lib/world/state";

const host = (u?: string) => { try { return new URL(u ?? "").hostname; } catch { return ""; } };
if (!process.env.DATABASE_URL || host(process.env.DATABASE_URL) === host(process.env.DATABASE_URL_PRODUCTION)) {
  console.error("Từ chối chạy: DATABASE_URL không phải nhánh dev (trùng host production hoặc chưa đặt).");
  process.exit(3);
}
const BASE = "http://localhost:3000/api";
let fails = 0;
const check = (name: string, ok: boolean, extra?: unknown) => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(extra)}`); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (tok: string | null, path: string): Promise<{ s: number; j: any }> => {
  const r = await fetch(BASE + path, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j };
};

async function main() {
  const today = vnToday();
  const back = (n: number) => addDaysIso(today, -n);
  const mk = async () => (await db.insert(users).values({ email: `world-state-e2e-${randomUUID()}@example.invalid`, passwordHash: "x" }).returning({ id: users.id }))[0];
  const a = await mk(), b = await mk(), c = await mk(), d = await mk();
  const extraUsers: string[] = [];
  try {
    const A = await signAccessToken(a.id), B = await signAccessToken(b.id), C = await signAccessToken(c.id);
    check("401 không token", (await call(null, "/world/state")).s === 401);

    // ---- gài dữ liệu cho A ----
    // hoạt động 35 ngày trước (Ông Táo) — rồi vắng tới 13 ngày trước (khoảng trống cho Chú Cuội)
    await db.insert(activityLogs).values({ userId: a.id, source: "DU_AN", action: "task.completed", title: "Việc cũ", createdAt: vnDayStart(back(35)) });
    // hành động tự động không được tính là ngày có hoạt động (nếu tính thì phá khoảng trống của Cuội)
    await db.insert(activityLogs).values({ userId: a.id, source: "DU_AN", action: "ats.synced", title: "Đồng bộ", createdAt: vnDayStart(back(20)) });
    // routine CHECK + WORKOUT tạo 30 ngày trước, làm đủ 14 ngày gần nhất (gồm trọn một tuần T2–CN) → Lái Đò, Gióng, Cuội ở lại
    const created = vnDayStart(back(30));
    const [rc] = await db.insert(routines).values({ userId: a.id, name: "Đọc sách", kind: "CHECK", createdAt: created }).returning({ id: routines.id });
    const [rw] = await db.insert(routines).values({ userId: a.id, name: "Chạy", kind: "WORKOUT", createdAt: created }).returning({ id: routines.id });
    const days = Array.from({ length: 14 }, (_, i) => back(13 - i));
    await db.insert(routineLogs).values(days.map((d) => ({ routineId: rc.id, logDate: d })));
    await db.insert(routineLogs).values(days.map((d) => ({ routineId: rw.id, logDate: d, durationMinutes: 30 })));
    // 3 tháng tài chính liền trước tháng này, có ngân sách, không vượt → Bà Chúa Kho
    const [acc] = await db.insert(financeAccounts).values({ userId: a.id, name: "Ví", type: "CASH" }).returning({ id: financeAccounts.id });
    const [cat] = await db.insert(financeCategories).values({ userId: a.id, name: "Ăn", kind: "EXPENSE" }).returning({ id: financeCategories.id });
    let monthDay = addDaysIso(monthBoundsOfIso(today).start, -1);
    for (let k = 0; k < 3; k++) {
      const mb = monthBoundsOfIso(monthDay);
      const [p] = await db.insert(projects).values({ userId: a.id, name: `Tháng ${mb.month}`, type: "FINANCE", startDate: mb.start, endDate: mb.end }).returning({ id: projects.id });
      await db.insert(financeBudgets).values({ userId: a.id, projectId: p.id, categoryId: cat.id, limitAmount: "100000" });
      await db.insert(financeTransactions).values({ userId: a.id, projectId: p.id, accountId: acc.id, categoryId: cat.id, kind: "EXPENSE", amount: "100000", occurredAt: vnDayStart(mb.start) });
      monthDay = addDaysIso(mb.start, -1);
    }

    // ---- lần 1 ----
    const s1 = await call(A, "/world/state");
    check("200 + đủ 9 Môn Khách", s1.s === 200 && s1.j.characters.length === 9, s1);
    const byId = (s: { j: { characters: Array<{ id: string; unlocked: boolean; unlockedAt: string | null }> } }) => new Map(s.j.characters.map((x) => [x.id, x]));
    const m1 = byId(s1);
    const expected = ["ongTao", "laiDo", "giong", "baChuaKho", "cuoi"];
    check("lần 1: newlyUnlocked có Ông Táo, Lái Đò, Cậu Gióng, Bà Chúa Kho, Chú Cuội", expected.every((id) => s1.j.newlyUnlocked.includes(id)), s1.j.newlyUnlocked);
    const intro1 = s1.j.line;
    check("lần 1: câu chủ động = ra mắt (gap_lan_dau / Cuội o_lai) của một người vừa mời", !!intro1 && ["gap_lan_dau", "o_lai"].includes(intro1.context) && s1.j.newlyUnlocked.includes(intro1.characterId), intro1);
    check("lần 1: không mời Trà Sư (chưa có môn Tiếng Anh / chuỗi 0)", !m1.get("traSu")?.unlocked && !s1.j.newlyUnlocked.includes("traSu"), m1.get("traSu"));
    check("amber + cá chép luôn có mặt, không có unlockedAt", m1.get("amber")?.unlocked === true && m1.get("caChep")?.unlocked === true && m1.get("amber")?.unlockedAt === null);
    check("chuỗi 0 → carpStage 1", s1.j.streakEnglish === 0 && s1.j.carpStage === 1, s1.j);
    check("Cuội: đã ở lại → stayed, present false", s1.j.cuoi.stayed === true && s1.j.cuoi.present === false, s1.j.cuoi);
    check("sương: Nghị Sự Đường 0 (routine hôm nay), Trà Đình 1 (chưa từng), Kiều Lâu 1 (hoạt động 'dọn đến' bị loại)",
      s1.j.fog.nghisu === 0 && s1.j.fog.tradinh === 1 && s1.j.fog.kieulau === 1, s1.j.fog);
    check("progress: Gióng 14/7, Ông Táo 35/30", s1.j.characters.find((x: { id: string }) => x.id === "giong").progress.current === 14
      && s1.j.characters.find((x: { id: string }) => x.id === "ongTao").progress.current === 35, s1.j.characters);
    // Thư Đồng đọc bảng sách dùng chung (Tàng Kinh Các không có user_id) → mọi user cùng kết quả; đặt kỳ vọng theo A
    const thu = m1.get("thuDong")?.unlocked === true;
    console.log(`(Thư Đồng theo dữ liệu sách chung của DEV: ${thu ? "đã mời" : "chưa"})`);
    const moved = await db.select().from(activityLogs).where(and(eq(activityLogs.userId, a.id), eq(activityLogs.action, MOVED_IN_ACTION)));
    check("mỗi Môn Khách mới một hoạt động Kiều Lâu '<tên> đã dọn đến trạch viện'",
      moved.length === s1.j.newlyUnlocked.length && moved.every((m) => m.source === "KIEU_LAU" && / đã dọn đến trạch viện$/.test(m.title)), moved.map((m) => m.title));

    // ---- lần 2: idempotent ----
    const s2 = await call(A, "/world/state");
    check("lần 2: newlyUnlocked rỗng", s2.s === 200 && s2.j.newlyUnlocked.length === 0, s2.j?.newlyUnlocked);
    // hàng đợi ra mắt: mỗi lần gọi một người, không lặp; hết hàng thì sang câu khác
    const introduced = [intro1.characterId];
    let lineN = s2.j.line;
    for (let k = 0; k < 8 && lineN && ["gap_lan_dau", "o_lai"].includes(lineN.context); k++) { introduced.push(lineN.characterId); lineN = (await call(A, "/world/state")).j.line; }
    check(`ra mắt lần lượt, mỗi lần một người, đủ ${s1.j.newlyUnlocked.length} người, không lặp`, introduced.length === s1.j.newlyUnlocked.length && new Set(introduced).size === introduced.length
      && [...introduced].sort().join() === [...s1.j.newlyUnlocked].sort().join(), { introduced, newly: s1.j.newlyUnlocked });
    check("hết hàng đợi ra mắt: câu sau không còn là ra mắt", !lineN || !["gap_lan_dau", "o_lai"].includes(lineN.context), lineN);
    const metaRows = await db.select().from(userCharacters).where(eq(userCharacters.userId, a.id));
    check("mọi người đã ra mắt có meta.introducedAt", introduced.every((id) => (metaRows.find((r) => r.characterId === id)?.meta as { introducedAt?: string } | null)?.introducedAt), metaRows.map((r) => [r.characterId, r.meta]));
    check("lần 2: unlockedAt không đổi", s2.j.characters.every((x: { id: string; unlockedAt: string | null }) => x.unlockedAt === m1.get(x.id)?.unlockedAt));
    check("lần 2: không ghi thêm hoạt động", (await db.select().from(activityLogs).where(and(eq(activityLogs.userId, a.id), eq(activityLogs.action, MOVED_IN_ACTION)))).length === moved.length);

    // ---- đã mời thì giữ: xoá buổi tập → luật Gióng hết đạt nhưng vẫn unlocked ----
    await db.delete(routineLogs).where(eq(routineLogs.routineId, rw.id));
    const s3 = await call(A, "/world/state");
    check("xoá buổi tập: Gióng vẫn unlocked, tiến độ về 0", byId(s3).get("giong")?.unlocked === true
      && s3.j.characters.find((x: { id: string }) => x.id === "giong").progress.current === 0 && s3.j.newlyUnlocked.length === 0, s3.j);

    // ---- Kiều Lâu hiện hoạt động "dọn đến" ----
    const w = await call(A, "/kieu-lau/world");
    check("/kieu-lau/world: sự kiện 'đã dọn đến trạch viện' ở Kiều Lâu",
      w.s === 200 && w.j.events.some((e: { from: string; text: string }) => e.from === "kieulau" && /đã dọn đến trạch viện/.test(e.text)), w.j?.events);

    // ---- gọi song song (user B, dữ liệu Ông Táo): không trùng dòng, tổng newlyUnlocked = 1 ----
    await db.insert(activityLogs).values({ userId: b.id, source: "TRA_DINH", action: "x", title: "Học cũ", createdAt: vnDayStart(back(40)) });
    const par = await Promise.all([call(B, "/world/state"), call(B, "/world/state"), call(B, "/world/state")]);
    const allNew = par.flatMap((p) => p.j.newlyUnlocked);
    const rowsB = await db.select().from(userCharacters).where(eq(userCharacters.userId, b.id));
    const wantB = thu ? ["ongTao", "thuDong"] : ["ongTao"];
    check("song song: mọi lần 200, mỗi Môn Khách mời đúng 1 lần, không trùng dòng", par.every((p) => p.s === 200)
      && [...allNew].sort().join() === wantB.join() && rowsB.length === wantB.length, { allNew, rows: rowsB.length });
    check("song song: đúng một lần gọi nhận câu ra mắt Ông Táo", par.filter((p) => p.j.line?.context === "gap_lan_dau" && p.j.line.characterId === "ongTao").length === 1, par.map((p) => p.j.line));
    check("B: Cuội hiện (vắng ≥ 3 ngày, chưa ở lại)", par[0].j.cuoi.present === true && par[0].j.cuoi.stayed === false, par[0].j.cuoi);
    check("B: Trà Đình sương 1 (40 ngày)", par[0].j.fog.tradinh === 1, par[0].j.fog);

    // ---- cô lập: C không có dữ liệu ----
    const sc = await call(C, "/world/state");
    const wantC = thu ? "amber,thuDong,caChep" : "amber,caChep";
    check("C: chỉ amber + cá chép (+ Thư Đồng theo sách chung), Cuội không hiện", sc.j.characters.filter((x: { unlocked: boolean }) => x.unlocked).map((x: { id: string }) => x.id).join() === wantC
      && sc.j.newlyUnlocked.length === (thu ? 1 : 0) && sc.j.cuoi.present === false, sc.j);
    check("C không có dòng nào của A", (await db.select().from(userCharacters).where(inArray(userCharacters.userId, [c.id]))).every((r) => r.characterId === "thuDong"));

    // ---- chuỗi Tiếng Anh thật (user D): môn tạm, id tiêm qua tham số chỉ dùng trong test — hằng số ENGLISH_SUBJECT_ID không đổi ----
    const [subj] = await db.insert(studySubjects).values({ userId: d.id, name: "Tiếng Anh (tạm)", dailyGoalMinutes: 20, createdAt: vnDayStart(back(80)) })
      .returning({ id: studySubjects.id });
    const studyDays = (fromBack: number, toBack: number) => Array.from({ length: fromBack - toBack + 1 }, (_, i) => back(fromBack - i));
    await db.insert(studyLogs).values(studyDays(29, 0).map((day) => ({ userId: d.id, subjectId: subj.id, logDate: day, minutes: 20 })));
    const e30 = await buildWorldState(d.id, new Date(), { englishSubjectId: subj.id });
    const traD = (s: typeof e30) => s.characters.find((x) => x.id === "traSu");
    check("chuỗi 30 ngày (mỗi ngày đủ 20 phút): Trà Sư được mời, carpStage 1", e30.streakEnglish === 30 && e30.newlyUnlocked.includes("traSu")
      && traD(e30)?.unlocked === true && e30.carpStage === 1, { streak: e30.streakEnglish, newly: e30.newlyUnlocked, carp: e30.carpStage });
    check("tiến độ cá chép 30/50, Trà Sư 30/30", JSON.stringify(e30.characters.find((x) => x.id === "caChep")?.progress) === JSON.stringify({ current: 30, target: 50 })
      && traD(e30)?.progress?.current === 30);
    await db.insert(studyLogs).values(studyDays(49, 30).map((day) => ({ userId: d.id, subjectId: subj.id, logDate: day, minutes: 20 })));
    const e50 = await buildWorldState(d.id, new Date(), { englishSubjectId: subj.id });
    check("chuỗi 50 ngày: carpStage 2, Trà Sư giữ nguyên, không mời lại", e50.streakEnglish === 50 && e50.carpStage === 2 && traD(e50)?.unlocked === true
      && !e50.newlyUnlocked.includes("traSu"), { streak: e50.streakEnglish, carp: e50.carpStage, newly: e50.newlyUnlocked });
    await db.insert(studyLogs).values({ userId: d.id, subjectId: subj.id, logDate: back(25), minutes: 5 }); // thêm 5 phút ngày đã đủ: không đổi chuỗi
    check("thêm buổi 5 phút vào một ngày đã đủ: chuỗi vẫn 50", (await buildWorldState(d.id, new Date(), { englishSubjectId: subj.id })).streakEnglish === 50);
    // ---- chào sáng (user E): gọi trong tiến trình với now cố định 06:00 / 07:00 / 12:00 giờ VN của hôm nay ----
    const e = await mk(); extraUsers.push(e.id);
    await db.insert(tasks).values({ userId: e.id, title: "Viết báo cáo", status: "PREP", dueDate: today, importance: 3, urgency: 3 });
    const at = (h: number) => new Date(vnDayStart(today).getTime() + h * 3600_000);
    const g6 = await buildWorldState(e.id, at(6));
    check("06:00 lần đầu trong ngày: amber.chao_sang với {task}, {task_count}", g6.line?.characterId === "amber" && g6.line.context === "chao_sang" && g6.line.vars.task === "Viết báo cáo" && g6.line.vars.task_count === 1, g6.line);
    const g7 = await buildWorldState(e.id, at(7));
    check("07:00 cùng ngày: không chào lại", g7.line?.context !== "chao_sang", g7.line);
    const amberRow = (await db.select().from(userCharacters).where(and(eq(userCharacters.userId, e.id), eq(userCharacters.characterId, "amber"))))[0];
    check("dòng amber giữ meta.greetedOn = hôm nay; Amber vẫn unlockedAt null trong phản hồi", (amberRow?.meta as { greetedOn?: string } | null)?.greetedOn === today
      && g7.characters.find((x) => x.id === "amber")?.unlockedAt === null, { meta: amberRow?.meta });
    const e2 = await mk(); extraUsers.push(e2.id);
    await db.insert(tasks).values({ userId: e2.id, title: "Việc trưa", status: "PREP", dueDate: today, importance: 3, urgency: 3 });
    const g12 = await buildWorldState(e2.id, at(12));
    check("12:00 (ngoài 5:00–11:00): không chào sáng", g12.line?.context !== "chao_sang", g12.line);

    // ---- Kiều Lâu: cảnh báo tách sang lib/kieu-lau-alerts.ts — route trả đúng như trước; {count} của lời thoại = số cảnh báo ----
    const f = await mk(); extraUsers.push(f.id);
    const [tk] = await db.insert(tasks).values({ userId: f.id, title: "Nộp hồ sơ", status: "PREP", dueDate: today, importance: 3, urgency: 3, notifyDeadline: true }).returning({ id: tasks.id });
    const mb = monthBoundsOfIso(today);
    const [accF] = await db.insert(financeAccounts).values({ userId: f.id, name: "Ví", type: "CASH" }).returning({ id: financeAccounts.id });
    const [catF] = await db.insert(financeCategories).values({ userId: f.id, name: "Ăn uống", kind: "EXPENSE" }).returning({ id: financeCategories.id });
    const [pF] = await db.insert(projects).values({ userId: f.id, name: "Tháng này", type: "FINANCE", startDate: mb.start, endDate: mb.end }).returning({ id: projects.id });
    const [bF] = await db.insert(financeBudgets).values({ userId: f.id, projectId: pF.id, categoryId: catF.id, limitAmount: "100000" }).returning({ id: financeBudgets.id });
    await db.insert(financeTransactions).values({ userId: f.id, projectId: pF.id, accountId: accF.id, categoryId: catF.id, kind: "EXPENSE", amount: "150000" });
    const nf = await call(await signAccessToken(f.id), "/kieu-lau/notifications");
    check("Kiều Lâu notifications: TASK_DUE + BUDGET_EXCEEDED đúng id / tiêu đề / href như trước",
      nf.s === 200 && JSON.stringify(nf.j.alerts.map((x: { id: string; kind: string; title: string; href: string }) => [x.id, x.kind, x.title, x.href])) === JSON.stringify([
        [`task:${tk.id}`, "TASK_DUE", 'Sắp/đã trễ hạn: "Nộp hồ sơ"', "/du-an"],
        [`budget:${bF.id}`, "BUDGET_EXCEEDED", 'Vượt ngân sách "Ăn uống"', `/finance/${pF.id}`],
      ]) && Array.isArray(nf.j.recentActivity), nf.j);
    const sf = await buildWorldState(f.id, at(14));
    check("{count} của lời thoại = số cảnh báo Kiều Lâu (2); việc hạn hôm nay có {hours}", sf.line?.vars.count === 2 && sf.line?.vars.task === "Nộp hồ sơ" && sf.line?.vars.hours === 10, sf.line);

    // ---- sương dày ở Trà Đình: chủ tòa đã mời tự nói suong_day; chưa mời thì Amber nói thay ----
    const mkFoggyTradinh = async (withTraSu: boolean) => {
      const u = await mk(); extraUsers.push(u.id);
      // hoạt động hôm nay ở 3 tòa còn lại ⇒ chỉ Trà Đình còn sương = 1 (Cuội không hiện: có hoạt động hôm nay)
      for (const source of ["DU_AN", "LEARN", "KIEU_LAU"] as const) await db.insert(activityLogs).values({ userId: u.id, source, action: "x.done", title: "Hôm nay", createdAt: at(9) });
      if (withTraSu) await db.insert(userCharacters).values({ userId: u.id, characterId: "traSu", meta: { introducedAt: at(8).toISOString() } });
      return buildWorldState(u.id, at(14));
    };
    const fogT = await mkFoggyTradinh(true);
    check("Trà Đình sương 1 + Trà Sư đã mời (đã ra mắt): traSu.suong_day, zone Trà Đình", fogT.fog.tradinh === 1 && fogT.fog.nghisu === 0
      && fogT.line?.characterId === "traSu" && fogT.line.context === "suong_day" && fogT.line.vars.zone === "Trà Đình", { fog: fogT.fog, line: fogT.line });
    const fogA = await mkFoggyTradinh(false);
    check("Trà Đình sương 1, Trà Sư chưa mời: Amber nói thay (amber.suong_day)", fogA.line?.characterId === "amber" && fogA.line.context === "suong_day" && fogA.line.vars.zone === "Trà Đình", fogA.line);

    const httpD = await call(await signAccessToken(d.id), "/world/state");
    check("route HTTP vẫn dùng hằng số thật (môn tạm ≠ ENGLISH_SUBJECT_ID ⇒ chuỗi 0), Trà Sư đã mời vẫn giữ",
      subj.id !== ENGLISH_SUBJECT_ID && httpD.j.streakEnglish === 0 && httpD.j.carpStage === 1 && httpD.j.characters.find((x: { id: string }) => x.id === "traSu").unlocked === true, httpD.j);

    console.log("Mẫu JSON (user tạm A, lần 2):", JSON.stringify({ ...s2.j, characters: s2.j.characters.map((x: { id: string; unlocked: boolean; progress: unknown }) => [x.id, x.unlocked, x.progress]) }));
  } finally {
    await db.delete(users).where(inArray(users.id, [a.id, b.id, c.id, d.id, ...extraUsers])); // cascade: môn, buổi học, routine, tháng tài chính, user_characters, hoạt động
  }
  console.log(fails ? `${fails} FAIL` : "ALL PASS");
  process.exit(fails ? 1 : 0);
}
main();
