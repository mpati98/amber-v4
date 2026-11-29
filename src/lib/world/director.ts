// Đạo diễn lời thoại Môn Khách: chọn TỐI ĐA MỘT câu chủ động cho mỗi lần gọi GET /api/world/state. Hàm thuần — test: director.test.ts.
// Trả { characterId, context, vars }, KHÔNG trả câu chữ: câu chữ nằm ở client (gói character, pickLines) → đổi câu mẫu không cần deploy backend.
// Thứ tự ưu tiên (../plan/mon-khach-tich-hop-ke-hoach.md, đã chốt 29/11/2026):
//   a. ra mắt: Môn Khách đã mời mà chưa ra mắt (introducedAt trống), unlockedAt cũ nhất trước → gap_lan_dau (Cuội: o_lai — không có gap_lan_dau)
//   b. Cuội đang hiện (present, chưa stayed) → suong_day | du_do
//   c. lần gọi đầu trong ngày VN, 05:00 ≤ giờ < 11:00, chưa chào hôm nay → amber.chao_sang
//   d. tòa có fog ≥ 0.6 (đậm nhất trước) → chủ tòa nói nếu đã mời (traSu, thuDong, laiDo đều có suong_day; Nghị Sự Đường là amber), chưa mời ⇒ amber;
//      nhac_viec nếu đủ biến, không thì suong_day; chủ tòa không có câu nào dùng được (dự phòng) ⇒ amber.suong_day
//   e. hôm nay đủ mục tiêu phút Tiếng Anh → traSu.khen (chưa mời ⇒ amber.khen)
//   f. còn lại → tan_gau của một Môn Khách đã mời (gồm Amber), ngẫu nhiên
// Mỗi ngữ cảnh chỉ được chọn khi có đủ biến mà ÍT NHẤT MỘT câu mẫu cần (CONTEXT_VARS); thiếu thì bỏ qua sang mức sau.

import type { CharacterId, Tower } from "./config";

/**
 * Biến cần của từng câu mẫu, theo (nhân vật, ngữ cảnh) — chép từ gói character `lineVarSets` (loi-thoai.js, commit f91b717: thêm suong_day cho traSu, thuDong).
 * Đổi câu mẫu có thêm / bớt biến ⇒ cập nhật bảng này. Ngữ cảnh không có trong bảng = nhân vật không có câu cho ngữ cảnh đó.
 */
export const CONTEXT_VARS: Readonly<Record<string, Readonly<Record<string, readonly (readonly string[])[]>>>> = {
  amber: { gap_lan_dau: [[]], chao_sang: [["task", "task_count"], ["task"]], nhac_viec: [["hours", "task"], ["goal", "minutes"]], khen: [["streak"], []], quay_lai: [[]], suong_day: [["zone"]], tan_gau: [[]] },
  traSu: { gap_lan_dau: [[]], chao_sang: [[]], nhac_viec: [["remaining"]], khen: [["streak"]], quay_lai: [[]], tan_gau: [[]], suong_day: [[]] },
  thuDong: { gap_lan_dau: [[]], chao_sang: [[]], nhac_viec: [["book", "days"]], khen: [["book"]], tan_gau: [[]], suong_day: [[]] },
  giong: { gap_lan_dau: [[]], chao_sang: [[], []], nhac_viec: [[], ["minutes"]], khen: [[], ["streak"]], quay_lai: [[]] },
  baChuaKho: { gap_lan_dau: [[]], chao_sang: [["budget_left", "category"]], nhac_viec: [["category", "day", "percent"]], khen: [["saved"]], am_quy: [["wallet"]] },
  ongTao: { gap_lan_dau: [[]], chao_sang: [[]], khen: [[]], bao_cao_nam: [["books", "study_hours", "tasks_done"]], tan_gau: [[]] },
  laiDo: { gap_lan_dau: [[]], chao_sang: [["count"]], ke_chuyen: [[], []], suong_day: [[]], tan_gau: [[]] },
  cuoi: { suong_day: [[]], du_do: [[]], quay_lai: [[]], o_lai: [[]], tan_gau: [[]] },
  caChep: { dang1: [["streak"]], dang2: [["left"]], hoa_rong: [[]], quay_lai: [[]] },
};

/** Môn Khách của tòa (sương): tòa → nhân vật. */
export const TOWER_CHARACTER: Readonly<Record<Tower, CharacterId>> = { tradinh: "traSu", tangkinh: "thuDong", kieulau: "laiDo", nghisu: "amber" };
export const TOWER_ZONE: Readonly<Record<Tower, string>> = { nghisu: "Nghị Sự Đường", tangkinh: "Tàng Kinh Các", tradinh: "Trà Đình", kieulau: "Kiều Lâu" };
export const FOG_LINE_THRESHOLD = 0.6;
export const MORNING_FROM_MIN = 5 * 60;   // 05:00 giờ VN (gồm)
export const MORNING_TO_MIN = 11 * 60;    // 11:00 giờ VN (không gồm)
/** Ngữ cảnh ra mắt riêng (nhân vật không có gap_lan_dau). */
const INTRO_CONTEXT: Partial<Record<CharacterId, string>> = { cuoi: "o_lai" };

export type LineVars = Partial<Record<"zone" | "streak" | "minutes" | "goal" | "remaining" | "task_count" | "task" | "hours" | "count", string | number>>;
export type DirectorLine = { characterId: CharacterId; context: string; vars: LineVars };

export type DirectorInput = {
  today: string;
  /** Phút trong ngày theo giờ VN (0–1439). */
  vnMinute: number;
  /** Dòng user_characters đã mời (không gồm amber / caChep): unlockedAt ISO, introducedAt ISO | null. */
  invited: Array<{ id: CharacterId; unlockedAt: string; introducedAt: string | null }>;
  cuoi: { present: boolean; stayed: boolean };
  /** meta.greetedOn của dòng amber (ngày VN đã chào sáng), null nếu chưa. */
  greetedOn: string | null;
  fog: Record<Tower, number>;
  streakEnglish: number;
  /** Phút Tiếng Anh hôm nay + mục tiêu ngày (null = môn chưa đặt mục tiêu / chưa cấu hình môn). */
  englishToday: { minutes: number; goal: number | null } | null;
  /** Việc chưa xong đến hạn hôm nay hoặc quá hạn, gấp nhất trước. hoursLeft: chỉ có khi hạn là hôm nay (giờ còn tới hết ngày VN). */
  dueTasks: Array<{ title: string; dueDate: string; hoursLeft: number | null }>;
  /** Số cảnh báo hiện tại của Kiều Lâu (server không lưu "đã đọc"). */
  kieuLauAlerts: number;
};

export type DirectorResult = {
  line: DirectorLine | null;
  /** Việc route phải ghi khi trả line: đánh dấu đã ra mắt / đã chào sáng hôm nay. */
  effect: { introduce: CharacterId } | { greet: string } | null;
};

/** Biến có từ dữ liệu sẵn có (chỉ gồm giá trị có thật — 0 việc thì không có task_count / task). zone thêm riêng ở mức d. */
export function buildVars(i: DirectorInput): LineVars {
  const v: LineVars = { streak: i.streakEnglish };
  if (i.englishToday && i.englishToday.goal != null) {
    v.minutes = i.englishToday.minutes; v.goal = i.englishToday.goal; v.remaining = Math.max(0, i.englishToday.goal - i.englishToday.minutes);
  }
  if (i.dueTasks.length) {
    v.task_count = i.dueTasks.length; v.task = i.dueTasks[0].title;
    if (i.dueTasks[0].hoursLeft != null && i.dueTasks[0].hoursLeft > 0) v.hours = i.dueTasks[0].hoursLeft;
  }
  if (i.kieuLauAlerts > 0) v.count = i.kieuLauAlerts;
  return v;
}

const hasVar = (v: LineVars, k: string) => v[k as keyof LineVars] !== undefined && v[k as keyof LineVars] !== null && v[k as keyof LineVars] !== "";
/** Nhân vật có ngữ cảnh này và ít nhất một câu mẫu đủ biến. */
export function contextUsable(id: string, context: string, v: LineVars): boolean {
  const sets = CONTEXT_VARS[id]?.[context];
  return !!sets && sets.some((need) => need.every((k) => hasVar(v, k)));
}

export function direct(i: DirectorInput, rnd: () => number = Math.random): DirectorResult {
  const v = buildVars(i);
  const line = (characterId: CharacterId, context: string, extra: LineVars = {}): DirectorLine => ({ characterId, context, vars: { ...v, ...extra } });
  const invitedIds = new Set(i.invited.map((c) => c.id));

  // a. ra mắt — mỗi lần một người, mời sớm nhất trước
  // mời trong cùng một lần gọi ⇒ unlockedAt trùng (cùng transaction): khoá phụ theo id cho thứ tự tất định
  const queue = i.invited.filter((c) => !c.introducedAt).sort((a, b) => a.unlockedAt.localeCompare(b.unlockedAt) || a.id.localeCompare(b.id));
  for (const c of queue) {
    const ctx = INTRO_CONTEXT[c.id] ?? "gap_lan_dau";
    if (contextUsable(c.id, ctx, v)) return { line: line(c.id, ctx), effect: { introduce: c.id } };
  }

  // b. Cuội đang hiện
  if (i.cuoi.present && !i.cuoi.stayed) {
    const ctxs = ["suong_day", "du_do"].filter((c) => contextUsable("cuoi", c, v));
    if (ctxs.length) return { line: line("cuoi", ctxs[Math.floor(rnd() * ctxs.length)]), effect: null };
  }

  // c. chào sáng — một lần mỗi ngày VN, 05:00 ≤ giờ < 11:00
  if (i.greetedOn !== i.today && i.vnMinute >= MORNING_FROM_MIN && i.vnMinute < MORNING_TO_MIN && contextUsable("amber", "chao_sang", v)) {
    return { line: line("amber", "chao_sang"), effect: { greet: i.today } };
  }

  // d. sương dày — tòa đậm nhất trước
  const foggy = (Object.keys(i.fog) as Tower[]).filter((t) => i.fog[t] >= FOG_LINE_THRESHOLD).sort((a, b) => i.fog[b] - i.fog[a]);
  for (const t of foggy) {
    const extra = { zone: TOWER_ZONE[t] }, vz = { ...v, ...extra };
    const owner = TOWER_CHARACTER[t];
    const who: CharacterId = owner === "amber" || invitedIds.has(owner) ? owner : "amber";
    for (const ctx of ["nhac_viec", "suong_day"]) if (contextUsable(who, ctx, vz)) return { line: line(who, ctx, extra), effect: null };
    if (who !== "amber" && contextUsable("amber", "suong_day", vz)) return { line: line("amber", "suong_day", extra), effect: null };
  }

  // e. đủ mục tiêu Tiếng Anh hôm nay
  if (i.englishToday && i.englishToday.goal != null && i.englishToday.minutes >= i.englishToday.goal) {
    const who: CharacterId = invitedIds.has("traSu") ? "traSu" : "amber";
    if (contextUsable(who, "khen", v)) return { line: line(who, "khen"), effect: null };
    if (who !== "amber" && contextUsable("amber", "khen", v)) return { line: line("amber", "khen"), effect: null };
  }

  // f. tán gẫu — Môn Khách đã mời (gồm Amber) có câu tan_gau
  const pool = (["amber", ...i.invited.map((c) => c.id)] as CharacterId[]).filter((id, k, a) => a.indexOf(id) === k && contextUsable(id, "tan_gau", v));
  if (pool.length) return { line: line(pool[Math.floor(rnd() * pool.length)], "tan_gau"), effect: null };
  return { line: null, effect: null };
}
