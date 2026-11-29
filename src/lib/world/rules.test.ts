// Test luật mời Môn Khách — chạy: npm test (node:test qua tsx). Hôm nay cố định 2026-11-28 (thứ Bảy);
// tuần trọn gần nhất: thứ Hai 16/11 → Chủ nhật 22/11; tuần này 23/11 → 29/11.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDaysIso } from "@/lib/deadline-alert";
import { datesBetween } from "@/lib/study-overview";
import {
  baChuaKho, carpProgress, carpStage, cuoi, daysSince, fog, giong, laiDo, oTao, thuDong, toVnDays, traSu, uniqDays, workoutDayMinutes,
  type FinanceMonth, type LaiDoRoutine,
} from "./rules";
import { evaluateWorld } from "./state";

const T = "2026-11-28";
const ALL = [1, 2, 3, 4, 5, 6, 7];
const back = (n: number) => addDaysIso(T, -n);

// ---------- ngày giờ VN ----------

test("toVnDays: ranh giới 17:00 UTC = 00:00 VN; chuỗi không múi giờ hiểu là UTC; bỏ trùng, tăng dần", () => {
  assert.deepEqual(toVnDays([new Date("2026-11-27T16:59:59Z")]), ["2026-11-27"]);
  assert.deepEqual(toVnDays([new Date("2026-11-27T17:00:00Z")]), ["2026-11-28"]);
  assert.deepEqual(toVnDays(["2026-11-27 17:30:00"]), ["2026-11-28"]); // cột timestamp không tz của Tàng Kinh Các
  assert.deepEqual(toVnDays(["2026-11-27T23:59:00+07:00", "2026-11-27T10:00:00Z", null, undefined, "rác"]), ["2026-11-27"]);
  assert.deepEqual(toVnDays(["2026-11-28T01:00:00Z", "2026-11-20T01:00:00Z"]), ["2026-11-20", "2026-11-28"]);
});

test("uniqDays bỏ ngày sau hôm nay; daysSince", () => {
  assert.deepEqual(uniqDays(["2026-11-29", T, T, "2026-11-01"], T), ["2026-11-01", T]);
  assert.equal(daysSince(null, T), null);
  assert.equal(daysSince(T, T), 0);
  assert.equal(daysSince(back(4), T), 4);
});

// ---------- Ông Táo ----------

test("Ông Táo: ngày đầu tiên cách 30 ngày thì đạt, 29 thì chưa; chưa có hoạt động = 0", () => {
  assert.deepEqual(oTao([back(29), back(3)], T), { met: false, progress: { current: 29, target: 30 } });
  assert.deepEqual(oTao([back(3), back(30)], T), { met: true, progress: { current: 30, target: 30 } });
  assert.deepEqual(oTao([], T), { met: false, progress: { current: 0, target: 30 } });
});

// ---------- Lái Đò ----------

const R = (o: Partial<LaiDoRoutine> & { doneDates: Iterable<string> }): LaiDoRoutine =>
  ({ id: "r", weekdays: ALL, createdDate: "2026-01-01", archivedDate: null, required: true, ...o });
const WEEK = datesBetween("2026-11-16", "2026-11-22");

test("Lái Đò: một routine xong đủ 7 ngày tuần 16–22 → đạt; thiếu một ngày → chưa", () => {
  assert.equal(laiDo([R({ doneDates: WEEK })], T).met, true);
  assert.equal(laiDo([R({ doneDates: WEEK.filter((d) => d !== "2026-11-19") })], T).met, false);
});

test("Lái Đò: routine tạo giữa tuần chỉ bị đòi từ ngày tạo", () => {
  const mid = R({ id: "moi", createdDate: "2026-11-18", doneDates: datesBetween("2026-11-18", "2026-11-22") });
  assert.equal(laiDo([R({ doneDates: WEEK }), mid], T).met, true);
  const midMiss = R({ id: "moi", createdDate: "2026-11-18", doneDates: datesBetween("2026-11-19", "2026-11-22") });
  assert.equal(laiDo([R({ doneDates: WEEK }), midMiss], T).met, false);
});

test("Lái Đò: routine lưu trữ giữa tuần không bị đòi từ ngày lưu trữ", () => {
  const arch = R({ id: "cu", archivedDate: "2026-11-19", doneDates: datesBetween("2026-11-16", "2026-11-18") });
  assert.equal(laiDo([R({ doneDates: WEEK }), arch], T).met, true);
  const archLate = R({ id: "cu", archivedDate: "2026-11-20", doneDates: datesBetween("2026-11-16", "2026-11-18") }); // 19/11 còn bị đòi
  assert.equal(laiDo([R({ doneDates: WEEK }), archLate], T).met, false);
});

test("Lái Đò: routine STUDY không đặt mục tiêu (required = false) không chặn; chỉ đòi ngày đến hạn theo thứ", () => {
  assert.equal(laiDo([R({ doneDates: WEEK }), R({ id: "hoc", required: false, doneDates: [] })], T).met, true);
  assert.equal(laiDo([R({ weekdays: [1, 3, 5], doneDates: ["2026-11-16", "2026-11-18", "2026-11-20"] })], T).met, true);
});

test("Lái Đò: tuần không có gì bị đòi không tính; tuần này (CN 29/11 chưa tới) chưa tính; tuần kết thúc hôm nay thì tính", () => {
  assert.equal(laiDo([], T).met, false);
  assert.equal(laiDo([R({ archivedDate: "2026-01-02", doneDates: [] })], T).met, false);
  const thisWeek = datesBetween("2026-11-23", T);
  const r = laiDo([R({ doneDates: thisWeek })], T);
  assert.equal(r.met, false);
  assert.deepEqual(r.progress, { current: 6, target: 6 });
  assert.equal(laiDo([R({ doneDates: datesBetween("2026-11-23", "2026-11-29") })], "2026-11-29").met, true);
});

test("Lái Đò: tiến độ tuần này = cặp đã xong / cặp đến hạn tới hôm nay", () => {
  const p = laiDo([R({ doneDates: ["2026-11-23", "2026-11-24"] }), R({ id: "b", weekdays: [6], doneDates: [] })], T).progress;
  assert.deepEqual(p, { current: 2, target: 7 }); // 6 ngày của routine a + thứ Bảy của routine b
});

// ---------- Cậu Gióng ----------

test("phút tập: có ghi phút dùng số đó; không ghi thì cộng bài DURATION; không có bài = 0; hai routine cùng ngày cộng dồn", () => {
  const m = workoutDayMinutes([
    { logDate: "2026-11-01", durationMinutes: 45, exerciseSeconds: 9999 },
    { logDate: "2026-11-02", durationMinutes: null, exerciseSeconds: 1800 },
    { logDate: "2026-11-03", durationMinutes: null, exerciseSeconds: 0 },
    { logDate: "2026-11-04", durationMinutes: 20, exerciseSeconds: 0 },
    { logDate: "2026-11-04", durationMinutes: 15, exerciseSeconds: 0 },
  ]);
  assert.deepEqual([...m], [["2026-11-01", 45], ["2026-11-02", 30], ["2026-11-03", 0], ["2026-11-04", 35]]);
});

const mins = (days: string[], v = 30) => new Map(days.map((d) => [d, v]));

test("Cậu Gióng: 7 ngày liền ≥ 30 phút → đạt; 6 ngày → chưa; một ngày 29 phút làm đứt", () => {
  assert.equal(giong(mins(datesBetween(back(6), T)), T).met, true);
  assert.equal(giong(mins(datesBetween(back(5), T)), T).met, false);
  const broken = mins(datesBetween(back(6), T)); broken.set(back(3), 29);
  assert.equal(giong(broken, T).met, false);
});

test("Cậu Gióng: chuỗi cũ đủ 7 vẫn đạt (đã mời thì giữ); tiến độ = chuỗi hiện tại, hôm nay chưa tập thì tính tới hôm qua", () => {
  const r = giong(mins(datesBetween(back(40), back(30))), T);
  assert.equal(r.met, true);
  assert.equal(r.bestRun, 11);
  assert.deepEqual(r.progress, { current: 0, target: 7 });
  assert.equal(giong(mins(datesBetween(back(3), back(1))), T).progress.current, 3);
  assert.equal(giong(mins(datesBetween(back(3), T)), T).progress.current, 4);
});

// ---------- Trà Sư + Cá Chép ----------

test("Lão Trà Sư: chuỗi 29 chưa, 30 đạt", () => {
  assert.equal(traSu(29).met, false);
  assert.deepEqual(traSu(30), { met: true, progress: { current: 30, target: 30 } });
});

test("carpStage: 0 / 49 → 1, 50 / 99 → 2, 100 → 3; mốc kế tiếp", () => {
  assert.deepEqual([0, 1, 49, 50, 99, 100, 365].map(carpStage), [1, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual(carpProgress(0), { current: 0, target: 50 });
  assert.deepEqual(carpProgress(50), { current: 50, target: 100 });
});

// ---------- Thư Đồng ----------

test("Thư Đồng: chỉ đếm sách xong trong năm; 4 chưa, 5 đạt; hai sách cùng ngày là hai sách", () => {
  const four = ["2026-01-05", "2026-03-01", "2026-03-01", "2026-11-27"];
  assert.deepEqual(thuDong([...four, "2025-12-31"], 2026), { met: false, progress: { current: 4, target: 5 } });
  assert.equal(thuDong([...four, "2026-11-28"], 2026).met, true);
});

// ---------- Bà Chúa Kho ----------

const M = (ym: string, ok: boolean | "none"): FinanceMonth => {
  const end = addDaysIso(addDaysIso(`${ym}-01`, 32).slice(0, 8) + "01", -1);
  return { startDate: `${ym}-01`, endDate: end, budgets: ok === "none" ? [] : [{ categoryId: "an", limitAmount: "100" }], spent: [{ categoryId: "an", total: ok === true ? "100" : "150" }] };
};

test("Bà Chúa Kho: 3 tháng liền đã kết thúc, có ngân sách, không vượt → đạt", () => {
  const r = baChuaKho([M("2026-08", true), M("2026-09", true), M("2026-10", true)], T);
  assert.equal(r.met, true);
  assert.deepEqual(r.progress, { current: 3, target: 3 });
});

test("Bà Chúa Kho: tháng không đặt ngân sách / tháng vượt / thiếu tháng làm đứt chuỗi", () => {
  assert.equal(baChuaKho([M("2026-07", true), M("2026-08", "none"), M("2026-09", true), M("2026-10", true)], T).met, false);
  assert.equal(baChuaKho([M("2026-07", true), M("2026-08", false), M("2026-09", true), M("2026-10", true)], T).met, false);
  assert.equal(baChuaKho([M("2026-07", true), M("2026-08", true), M("2026-10", true)], T).bestRun, 2);
});

test("Bà Chúa Kho: tháng chưa kết thúc không tính; thứ tự đầu vào không quan trọng; chuỗi cũ vẫn đạt nhưng tiến độ hiện tại = 0 khi tháng trước hỏng", () => {
  assert.equal(baChuaKho([M("2026-11", true), M("2026-09", true), M("2026-10", true)], T).met, false);
  const old = baChuaKho([M("2026-10", false), M("2026-05", true), M("2026-06", true), M("2026-07", true)], T);
  assert.equal(old.met, true);
  assert.equal(old.progress.current, 0);
  assert.equal(baChuaKho([M("2026-05", true)], T).progress.current, 0); // tháng kết thúc gần nhất không phải tháng 10
});

// ---------- Chú Cuội ----------

test("Chú Cuội present: hoạt động gần nhất cách 3 ngày → hiện, 2 ngày → chưa; chưa từng hoạt động → không hiện", () => {
  assert.equal(cuoi([back(10), back(3)], T).present, true);
  assert.equal(cuoi([back(10), back(2)], T).present, false);
  assert.equal(cuoi([], T).present, false);
});

test("Chú Cuội ở lại: khoảng trống 3 ngày rồi 14 ngày liền → đạt; khoảng trống 2 ngày → chưa; 13 ngày liền → chưa", () => {
  const ret = (gap: number, run: number) => {
    const runStart = back(run - 1);
    return [addDaysIso(runStart, -gap - 1), ...datesBetween(runStart, T)];
  };
  assert.equal(cuoi(ret(3, 14), T).stayedEarned, true);
  assert.deepEqual(cuoi(ret(3, 14), T).progress, { current: 14, target: 14 });
  assert.equal(cuoi(ret(2, 14), T).stayedEarned, false);
  assert.equal(cuoi(ret(3, 13), T).stayedEarned, false);
  assert.deepEqual(cuoi(ret(3, 5), T).progress, { current: 5, target: 14 });
  assert.equal(cuoi(ret(2, 5), T).progress.current, 0);
});

test("Chú Cuội: lần ở lại trong quá khứ vẫn tính; đang vắng thì tiến độ 0", () => {
  const past = [back(60), ...datesBetween(back(55), back(42))]; // trống 4 ngày rồi 14 ngày
  const r = cuoi(past, T);
  assert.equal(r.stayedEarned, true);
  assert.equal(r.present, true);
  assert.equal(r.progress.current, 0);
});

// ---------- Sương ----------

test("fog: 0 ngày = 0, tuyến tính, ≥ 5 ngày = 1, chưa từng có = 1", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(fog), [0, 0.2, 0.4, 0.6, 0.8, 1, 1]);
  assert.equal(fog(null), 1);
});

// ---------- tổng hợp ----------

test("evaluateWorld: ghép luật, sương theo ngày gần nhất của từng tòa", () => {
  const ev = evaluateWorld({
    today: T,
    activeDays: [back(40), back(1)],
    towerDays: { nghisu: [back(1)], tangkinh: [], tradinh: [back(3)], kieulau: [back(10), T] },
    laiDoRoutines: [], workoutLogs: [], streakEnglish: 55, booksFinished: [], financeMonths: [], englishToday: null, dueTasks: [],
  });
  assert.deepEqual([...ev.met], ["ongTao", "traSu"]); // chuỗi 55 ≥ 30
  assert.deepEqual(ev.fog, { nghisu: 0.2, tangkinh: 1, tradinh: 0.6, kieulau: 0 });
  assert.equal(ev.carpStage, 2);
  assert.deepEqual(ev.progress.caChep, { current: 55, target: 100 });
  assert.equal(ev.progress.amber, null);
});
