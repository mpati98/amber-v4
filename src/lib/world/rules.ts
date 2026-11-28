// Luật mời Môn Khách + sương + dạng cá chép. TOÀN hàm thuần: nhận dữ liệu thô (ngày VN "YYYY-MM-DD", log, tháng, ngân sách…),
// không truy vấn DB — phần tải ở lib/world/load.ts. Test: rules.test.ts. Định nghĩa: ../plan/mon-khach-tich-hop-ke-hoach.md mục 3.
//
// Ngữ nghĩa "met" (đã chốt ở bước 3, xem rules.test.ts): luật dạng chuỗi / tuần / tháng xét MỌI lần đạt trong cửa sổ nhìn lùi
// (WORLD_LOOKBACK_DAYS), vì đã mời thì giữ — đạt trước khi có tính năng vẫn được mời. Trà Sư theo chuỗi HIỆN TẠI (overview.streak).
// "progress" luôn là trạng thái hiện tại (chuỗi đang chạy, tuần này, sách năm nay…) để client hiện tiến độ.
import { addDaysIso } from "@/lib/deadline-alert";
import { exceededBudgets, type BudgetLimit, type CategorySpend } from "@/lib/finance-budget";
import { isoWeekday } from "@/lib/routine-stats";
import { dayDiff, weekBounds } from "@/lib/study-overview";
import { vnToday } from "@/lib/vn-time";
import { THRESHOLDS, WORLD_LOOKBACK_DAYS } from "./config";

export type Progress = { current: number; target: number };
export type RuleResult = { met: boolean; progress: Progress };

// ---------- tiện ích ngày ----------

/**
 * Thời điểm → ngày VN, bỏ trùng, tăng dần. Chuỗi KHÔNG có múi giờ (cột `timestamp` không tz của Tàng Kinh Các, do `now()` của
 * Postgres chạy UTC ghi) được hiểu là UTC.
 */
export function toVnDays(stamps: Array<Date | string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const s of stamps) {
    if (s == null) continue;
    const d = s instanceof Date ? s : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(" ", "T")}Z`);
    if (!Number.isNaN(d.getTime())) out.add(vnToday(d));
  }
  return [...out].sort();
}

/** Ngày duy nhất ≤ today, tăng dần. */
export function uniqDays(days: Iterable<string>, today: string): string[] {
  return [...new Set(days)].filter((d) => d <= today).sort();
}

/** Số ngày từ ngày [last] tới [today]; null khi chưa từng có. */
export function daysSince(last: string | null | undefined, today: string): number | null {
  return last ? Math.max(0, dayDiff(last, today)) : null;
}

// ---------- Ông Táo: ngày có hoạt động đầu tiên cách hôm nay ≥ 30 ngày ----------

export function oTao(activeDays: Iterable<string>, today: string): RuleResult {
  const days = uniqDays(activeDays, today);
  const current = days.length ? dayDiff(days[0], today) : 0;
  return { met: current >= THRESHOLDS.oTaoDays, progress: { current, target: THRESHOLDS.oTaoDays } };
}

// ---------- Lái Đò: một tuần (T2–CN) mọi routine đều xong ----------

export type LaiDoRoutine = {
  id: string;
  weekdays: number[];
  /** Ngày tạo (VN). Trước ngày này routine không bị đòi. */
  createdDate: string;
  /** Ngày lưu trữ (VN) hoặc null. Từ ngày này trở đi không bị đòi. */
  archivedDate: string | null;
  /** false = không bao giờ hoàn thành được theo thiết kế (routine STUDY mà môn chưa đặt mục tiêu ngày) → bỏ qua, không chặn Lái Đò. */
  required: boolean;
  /** Ngày đã xong: CHECK/WORKOUT = có routine_logs; STUDY = tổng phút ≥ mục tiêu môn. */
  doneDates: Iterable<string>;
};

/** Cặp (routine, ngày) bị đòi trong [from, to]: đến hạn theo thứ, đã tạo, chưa lưu trữ, routine required. */
function weekPairs(routines: Array<LaiDoRoutine & { done: Set<string> }>, from: string, to: string) {
  let due = 0, done = 0;
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    const wd = isoWeekday(d);
    for (const r of routines) {
      if (!r.required || d < r.createdDate || (r.archivedDate && d >= r.archivedDate) || !r.weekdays.includes(wd)) continue;
      due++;
      if (r.done.has(d)) done++;
    }
  }
  return { due, done };
}

/** Tuần đạt = tuần đã hết (Chủ nhật ≤ hôm nay), có ≥ 1 cặp bị đòi, mọi cặp đều xong. progress = tuần này tới hôm nay. */
export function laiDo(routines: LaiDoRoutine[], today: string, lookbackDays = WORLD_LOOKBACK_DAYS): RuleResult & { weeksMet: number } {
  const rs = routines.map((r) => ({ ...r, done: new Set(r.doneDates) }));
  let weeksMet = 0;
  for (let mon = weekBounds(addDaysIso(today, -lookbackDays)).start; addDaysIso(mon, 6) <= today; mon = addDaysIso(mon, 7)) {
    const p = weekPairs(rs, mon, addDaysIso(mon, 6));
    if (p.due > 0 && p.done === p.due) weeksMet++;
  }
  const cur = weekPairs(rs, weekBounds(today).start, today);
  return { met: weeksMet > 0, weeksMet, progress: { current: cur.done, target: cur.due } };
}

// ---------- Cậu Gióng: 7 ngày liền tập ≥ 30 phút ----------

export type WorkoutLog = {
  logDate: string;
  durationMinutes: number | null;
  /** Tổng giây các bài DURATION của buổi (0 khi không có bài / chỉ bài đếm lần). */
  exerciseSeconds: number;
};

/** Phút tập theo ngày: buổi có ghi phút dùng số đó; không ghi phút thì cộng thời lượng bài tập; không có bài = 0. */
export function workoutDayMinutes(logs: WorkoutLog[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of logs) m.set(l.logDate, (m.get(l.logDate) ?? 0) + (l.durationMinutes ?? l.exerciseSeconds / 60));
  return m;
}

/** met = có chuỗi ≥ 7 ngày liền (mỗi ngày ≥ 30 phút) trong cửa sổ; progress = chuỗi hiện tại (hôm nay chưa đủ thì tính tới hôm qua). */
export function giong(minutesByDay: Map<string, number>, today: string, lookbackDays = WORLD_LOOKBACK_DAYS): RuleResult & { bestRun: number } {
  const ok = (d: string) => (minutesByDay.get(d) ?? 0) >= THRESHOLDS.giongMinutes;
  let run = 0, best = 0;
  for (let d = addDaysIso(today, -lookbackDays); d <= today; d = addDaysIso(d, 1)) {
    run = ok(d) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let current = 0;
  for (let d = ok(today) ? today : addDaysIso(today, -1); ok(d) && current <= lookbackDays; d = addDaysIso(d, -1)) current++;
  return { met: best >= THRESHOLDS.giongDays, bestRun: best, progress: { current, target: THRESHOLDS.giongDays } };
}

// ---------- Lão Trà Sư + Cá Chép: chuỗi học môn Tiếng Anh ----------

export function traSu(streakEnglish: number): RuleResult {
  return { met: streakEnglish >= THRESHOLDS.traSuStreak, progress: { current: streakEnglish, target: THRESHOLDS.traSuStreak } };
}

/** 1–49 → 1, 50–99 → 2, ≥ 100 → 3. Chuỗi 0 vẫn là dạng 1 (cá chép luôn có mặt). */
export function carpStage(streakEnglish: number): 1 | 2 | 3 {
  return streakEnglish >= 100 ? 3 : streakEnglish >= 50 ? 2 : 1;
}

/** Mốc dạng kế tiếp (tiến độ của cá chép): 50, rồi 100; đã dạng 3 thì 100. */
export function carpProgress(streakEnglish: number): Progress {
  return { current: streakEnglish, target: streakEnglish >= 50 ? 100 : 50 };
}

// ---------- Thư Đồng: ≥ 5 sách đọc xong trong năm ----------

/** [finishedDays]: ngày VN đọc xong của sách trạng thái READ. */
export function thuDong(finishedDays: Iterable<string>, year: number): RuleResult {
  let current = 0;
  for (const d of finishedDays) if (d.startsWith(`${year}-`)) current++;
  return { met: current >= THRESHOLDS.thuDongBooks, progress: { current, target: THRESHOLDS.thuDongBooks } };
}

// ---------- Bà Chúa Kho: 3 tháng tài chính liền không mục nào vượt ngân sách ----------

export type FinanceMonth = { startDate: string | null; endDate: string | null; budgets: BudgetLimit[]; spent: CategorySpend[] };

const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/** Tháng đạt = đã kết thúc (end < hôm nay), CÓ ngân sách, không mục nào vượt. Tháng không đặt ngân sách / thiếu tháng làm đứt chuỗi. */
export function baChuaKho(months: FinanceMonth[], today: string): RuleResult & { bestRun: number } {
  const done = months
    .filter((m): m is FinanceMonth & { startDate: string; endDate: string } => !!m.startDate && !!m.endDate && m.endDate < today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  let run = 0, best = 0, prev: number | null = null;
  for (const m of done) {
    const idx = monthIndex(m.startDate);
    const good = m.budgets.length > 0 && exceededBudgets(m.budgets, m.spent).length === 0;
    run = good ? (prev !== null && idx === prev + 1 && run > 0 ? run + 1 : 1) : 0;
    prev = idx;
    best = Math.max(best, run);
  }
  // chuỗi hiện tại chỉ còn khi tháng đã kết thúc gần nhất là tháng liền trước tháng này
  const current = prev !== null && prev === monthIndex(today) - 1 ? run : 0;
  return { met: best >= THRESHOLDS.baChuaKhoMonths, bestRun: best, progress: { current, target: THRESHOLDS.baChuaKhoMonths } };
}

// ---------- Chú Cuội ----------

export type CuoiResult = { present: boolean; stayedEarned: boolean; progress: Progress };

/**
 * present = có ít nhất một ngày hoạt động và (hôm nay − ngày hoạt động gần nhất) ≥ 3.
 * stayedEarned = có một khoảng trống ≥ 3 ngày KHÔNG hoạt động giữa hai ngày hoạt động, ngay sau đó 14 ngày liền có hoạt động.
 * progress = số ngày liền đang giữ kể từ lần quay lại gần nhất (sau khoảng trống ≥ 3), 0 nếu chưa có lần quay lại.
 */
export function cuoi(activeDays: Iterable<string>, today: string): CuoiResult {
  const days = uniqDays(activeDays, today);
  const target = THRESHOLDS.cuoiStay;
  if (!days.length) return { present: false, stayedEarned: false, progress: { current: 0, target } };
  const present = dayDiff(days[days.length - 1], today) >= THRESHOLDS.cuoiGap;
  let stayedEarned = false, current = 0, returnStart = -1;
  for (let i = 1; i < days.length; i++) {
    const idle = dayDiff(days[i - 1], days[i]) - 1;
    if (idle >= THRESHOLDS.cuoiGap) returnStart = i;
    else if (idle > 0) returnStart = -1; // đứt chuỗi nhưng khoảng trống ngắn: lần quay lại đó không còn tính
    if (returnStart >= 0) {
      const len = i - returnStart + 1;
      if (len >= target) stayedEarned = true;
      if (i === days.length - 1) current = len;
    }
  }
  if (present) current = 0;
  return { present, stayedEarned, progress: { current: Math.min(current, target), target } };
}

// ---------- Sương ----------

/** 0 ngày không hoạt động = 0, tuyến tính tới ≥ 5 ngày = 1; chưa từng có hoạt động (null) = 1. Làm tròn 2 chữ số. */
export function fog(daysIdle: number | null): number {
  if (daysIdle == null) return 1;
  return Math.round(Math.min(1, Math.max(0, daysIdle / THRESHOLDS.fogFullDays)) * 100) / 100;
}
