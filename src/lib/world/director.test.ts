// Test đạo diễn lời thoại Môn Khách — chạy: npm test. Hôm nay cố định 2026-11-29.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildVars, contextUsable, direct, type DirectorInput } from "./director";
import { vnMinuteOf } from "./state";

const T = "2026-11-29";
const NOON = 14 * 60; // 14:00 — ngoài khung chào sáng
const base = (o: Partial<DirectorInput> = {}): DirectorInput => ({
  today: T, vnMinute: NOON, invited: [], cuoi: { present: false, stayed: false }, greetedOn: null,
  fog: { nghisu: 0, tangkinh: 0, tradinh: 0, kieulau: 0 }, streakEnglish: 0, englishToday: null, dueTasks: [], kieuLauAlerts: 0, ...o,
});
const inv = (id: DirectorInput["invited"][number]["id"], unlockedAt: string, introducedAt: string | null = null) => ({ id, unlockedAt, introducedAt });
const first = () => 0;

// ---------- a. ra mắt ----------

test("ra mắt: 3 người mời cùng lúc → 3 lần gọi ra mắt lần lượt theo unlockedAt, lần 4 hết hàng đợi", () => {
  let invited = [inv("giong", "2026-11-29T01:00:02Z"), inv("ongTao", "2026-11-29T01:00:00Z"), inv("traSu", "2026-11-29T01:00:01Z")];
  const seen: string[] = [];
  for (let k = 0; k < 3; k++) {
    const r = direct(base({ invited }), first);
    assert.equal(r.line?.context, "gap_lan_dau");
    assert.deepEqual(r.effect, { introduce: r.line!.characterId });
    seen.push(r.line!.characterId);
    invited = invited.map((c) => (c.id === r.line!.characterId ? { ...c, introducedAt: "2026-11-29T01:05:00Z" } : c)); // route ghi introducedAt
  }
  assert.deepEqual(seen, ["ongTao", "traSu", "giong"]);
  const r4 = direct(base({ invited }), first);
  assert.notEqual(r4.line?.context, "gap_lan_dau");
  assert.equal(r4.effect, null);
});

test("ra mắt: unlockedAt trùng (mời cùng một lần gọi) → thứ tự theo id, tất định", () => {
  const at = "2026-11-29T01:00:00Z";
  assert.equal(direct(base({ invited: [inv("traSu", at), inv("baChuaKho", at), inv("ongTao", at)] }), first).line?.characterId, "baChuaKho");
});

test("ra mắt đứng trước mọi mức khác (Cuội hiện, sáng sớm, sương dày); Cuội ra mắt bằng o_lai", () => {
  const r = direct(base({ invited: [inv("cuoi", "2026-11-29T00:00:00Z")], cuoi: { present: false, stayed: true }, vnMinute: 6 * 60,
    fog: { nghisu: 1, tangkinh: 1, tradinh: 1, kieulau: 1 }, dueTasks: [{ title: "X", dueDate: T, hoursLeft: 3 }] }), first);
  assert.deepEqual([r.line?.characterId, r.line?.context], ["cuoi", "o_lai"]);
});

// ---------- b. Cuội đang hiện ----------

test("Cuội đang hiện (present, chưa stayed) → cuoi.suong_day hoặc du_do; đã stayed thì không", () => {
  const ctxs = new Set([0, 0.99].map((x) => direct(base({ cuoi: { present: true, stayed: false } }), () => x).line?.context));
  assert.deepEqual([...ctxs].sort(), ["du_do", "suong_day"]);
  assert.equal(direct(base({ cuoi: { present: true, stayed: false } }), first).line?.characterId, "cuoi");
  assert.notEqual(direct(base({ cuoi: { present: false, stayed: true } }), first).line?.characterId, "cuoi");
});

// ---------- c. chào sáng ----------

const morning = (vnMinute: number, o: Partial<DirectorInput> = {}) => direct(base({ vnMinute, dueTasks: [{ title: "Báo cáo", dueDate: T, hoursLeft: 10 }], ...o }), first);

test("chào sáng: ranh giới 05:00 (gồm) và 11:00 (không gồm) giờ VN", () => {
  assert.equal(morning(4 * 60 + 59).line?.context === "chao_sang", false);
  assert.equal(morning(5 * 60).line?.context, "chao_sang");
  assert.equal(morning(10 * 60 + 59).line?.context, "chao_sang");
  assert.equal(morning(11 * 60).line?.context === "chao_sang", false);
  assert.deepEqual(morning(6 * 60).effect, { greet: T });
});

test("chào sáng chỉ một lần mỗi ngày: đã chào hôm nay thì không; hôm qua thì có", () => {
  assert.notEqual(morning(6 * 60, { greetedOn: T }).line?.context, "chao_sang");
  assert.equal(morning(6 * 60, { greetedOn: "2026-11-28" }).line?.context, "chao_sang");
});

test("chào sáng thiếu biến (không có việc → không có {task}) thì bỏ qua sang mức sau, không đánh dấu đã chào", () => {
  const r = direct(base({ vnMinute: 6 * 60 }), first);
  assert.notEqual(r.line?.context, "chao_sang");
  assert.equal(r.effect, null);
});

test("vnMinuteOf: giờ VN = UTC + 7", () => {
  assert.equal(vnMinuteOf(new Date("2026-11-28T22:00:00Z")), 5 * 60);
  assert.equal(vnMinuteOf(new Date("2026-11-29T03:59:00Z")), 10 * 60 + 59);
  assert.equal(vnMinuteOf(new Date("2026-11-29T04:00:00Z")), 11 * 60);
  assert.equal(vnMinuteOf(new Date("2026-11-28T17:00:00Z")), 0);
});

// ---------- d. sương dày ----------

test("sương ≥ 0.6: Trà Đình + Trà Sư đã mời + còn phút Tiếng Anh → traSu.nhac_viec ({remaining})", () => {
  const r = direct(base({ invited: [inv("traSu", "2026-11-01T00:00:00Z", "x")], fog: { nghisu: 0, tangkinh: 0, tradinh: 0.6, kieulau: 0 }, englishToday: { minutes: 10, goal: 30 } }), first);
  assert.deepEqual([r.line?.characterId, r.line?.context, r.line?.vars.remaining, r.line?.vars.zone], ["traSu", "nhac_viec", 20, "Trà Đình"]);
});

test("sương: chủ tòa đã mời tự nói — Trà Sư (thiếu biến nhac_viec) → traSu.suong_day; Thư Đồng → thuDong.suong_day", () => {
  const r = direct(base({ invited: [inv("traSu", "2026-11-01T00:00:00Z", "x")], fog: { nghisu: 0, tangkinh: 0, tradinh: 0.8, kieulau: 0 } }), first);
  assert.deepEqual([r.line?.characterId, r.line?.context, r.line?.vars.zone], ["traSu", "suong_day", "Trà Đình"]);
  const t = direct(base({ invited: [inv("thuDong", "2026-11-01T00:00:00Z", "x")], fog: { nghisu: 0, tangkinh: 0.7, tradinh: 0, kieulau: 0 } }), first);
  assert.deepEqual([t.line?.characterId, t.line?.context, t.line?.vars.zone], ["thuDong", "suong_day", "Tàng Kinh Các"]);
});

test("sương: chủ tòa CHƯA mời → Amber nói thay (Trà Đình, Tàng Kinh Các)", () => {
  for (const [tower, zone] of [["tradinh", "Trà Đình"], ["tangkinh", "Tàng Kinh Các"]] as const) {
    const r = direct(base({ fog: { nghisu: 0, tangkinh: 0, tradinh: 0, kieulau: 0, [tower]: 1 } }), first);
    assert.deepEqual([r.line?.characterId, r.line?.context, r.line?.vars.zone], ["amber", "suong_day", zone]);
  }
});

test("sương: chủ tòa chưa mời → Amber; Kiều Lâu + Lái Đò đã mời → laiDo.suong_day; tòa đậm nhất trước; 0.59 không tính", () => {
  const notInvited = direct(base({ fog: { nghisu: 0, tangkinh: 0.9, tradinh: 0, kieulau: 0 } }), first);
  assert.deepEqual([notInvited.line?.characterId, notInvited.line?.vars.zone], ["amber", "Tàng Kinh Các"]);
  const lai = direct(base({ invited: [inv("laiDo", "2026-11-01T00:00:00Z", "x")], fog: { nghisu: 0.7, tangkinh: 0, tradinh: 0, kieulau: 0.9 } }), first);
  assert.deepEqual([lai.line?.characterId, lai.line?.context], ["laiDo", "suong_day"]);
  const low = direct(base({ fog: { nghisu: 0.59, tangkinh: 0.59, tradinh: 0.59, kieulau: 0.59 } }), first);
  assert.equal(low.line?.context, "tan_gau");
});

test("sương ở Nghị Sự Đường: amber.nhac_viec khi có việc hạn hôm nay ({task}, {hours}); quá hạn (không có giờ) → suong_day", () => {
  const fog = { nghisu: 1, tangkinh: 0, tradinh: 0, kieulau: 0 };
  const due = direct(base({ fog, dueTasks: [{ title: "Báo cáo", dueDate: T, hoursLeft: 5 }] }), first);
  assert.deepEqual([due.line?.context, due.line?.vars.task, due.line?.vars.hours], ["nhac_viec", "Báo cáo", 5]);
  const overdue = direct(base({ fog, dueTasks: [{ title: "Cũ", dueDate: "2026-11-20", hoursLeft: null }] }), first);
  assert.equal(overdue.line?.context, "suong_day");
});

// ---------- e. đủ mục tiêu Tiếng Anh ----------

test("đủ mục tiêu phút Tiếng Anh hôm nay → traSu.khen; Trà Sư chưa mời → amber.khen; chưa đủ thì không", () => {
  const done = { minutes: 30, goal: 30 };
  assert.deepEqual([direct(base({ invited: [inv("traSu", "2026-11-01T00:00:00Z", "x")], englishToday: done, streakEnglish: 31 }), first).line].map((l) => [l?.characterId, l?.context]), [["traSu", "khen"]]);
  assert.deepEqual([direct(base({ englishToday: done }), first).line].map((l) => [l?.characterId, l?.context]), [["amber", "khen"]]);
  assert.equal(direct(base({ englishToday: { minutes: 29, goal: 30 } }), first).line?.context, "tan_gau");
});

// ---------- f. tán gẫu ----------

test("tán gẫu: ngẫu nhiên trong Amber + người đã mời có câu tan_gau (Gióng không có tan_gau → không bao giờ)", () => {
  const invited = [inv("giong", "2026-11-01T00:00:00Z", "x"), inv("ongTao", "2026-11-02T00:00:00Z", "x")];
  const who = new Set(Array.from({ length: 20 }, (_, k) => direct(base({ invited }), () => k / 20).line?.characterId));
  assert.deepEqual([...who].sort(), ["amber", "ongTao"]);
});

// ---------- biến ----------

test("buildVars: chỉ có biến có thật; 0 việc ⇒ không có task / task_count; Kiều Lâu 0 cảnh báo ⇒ không có count", () => {
  assert.deepEqual(buildVars(base()), { streak: 0 });
  const v = buildVars(base({ englishToday: { minutes: 40, goal: 30 }, dueTasks: [{ title: "A", dueDate: T, hoursLeft: 2 }, { title: "B", dueDate: T, hoursLeft: 2 }], kieuLauAlerts: 3 }));
  assert.deepEqual(v, { streak: 0, minutes: 40, goal: 30, remaining: 0, task_count: 2, task: "A", hours: 2, count: 3 });
  assert.equal(buildVars(base({ englishToday: { minutes: 5, goal: null } })).minutes, undefined, "môn chưa đặt mục tiêu ⇒ không có minutes/goal");
});

test("contextUsable: thiếu biến thì bỏ ngữ cảnh; nhân vật không có ngữ cảnh ⇒ false", () => {
  assert.equal(contextUsable("amber", "chao_sang", {}), false);
  assert.equal(contextUsable("amber", "chao_sang", { task: "x" }), true);
  assert.equal(contextUsable("traSu", "suong_day", {}), true, "Trà Sư có suong_day (f91b717), không cần biến");
  assert.equal(contextUsable("giong", "suong_day", { zone: "Nghị Sự Đường" }), false, "Gióng không có suong_day");
  assert.equal(contextUsable("amber", "khen", {}), true, "amber.khen có câu không cần biến");
});
