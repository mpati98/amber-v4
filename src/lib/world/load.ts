// Tải dữ liệu thô cho luật mời Môn Khách (lib/world/rules.ts). Gộp thẳng từ bảng gốc, đổi sang ngày VN, nhìn lùi tối đa
// WORLD_LOOKBACK_DAYS. Không ghi gì. Nguồn theo ../plan/mon-khach-tich-hop-ke-hoach.md mục 3 + báo cáo bước 0:
// - ngày có hoạt động (Ông Táo, Chú Cuội) = activity_logs (trừ EXCLUDED_ACTIONS) ∪ routine_logs ∪ study_logs ∪ study_card_reviews ∪ sleep_logs
//   (chỉ bảng có user_id; Tàng Kinh Các dùng chung nên chỉ tính vào sương của tòa đó)
// - sương: Nghị Sự Đường = DU_AN/FINANCE + routine_logs (tick routine không ghi activity); Tàng Kinh Các = LEARN + publications / documents /
//   highlights (bảng không có user_id, Tàng Kinh Các dùng chung theo đăng nhập); Trà Đình = TRA_DINH + study_logs + study_card_reviews; Kiều Lâu = KIEU_LAU/MUSIC.
import { and, asc, eq, gte, inArray, isNotNull, lte, ne, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activityLogs, documents, financeBudgets, financeTransactions, highlights, projects, publications, routineLogs, routines,
  sleepLogs, studyCardReviews, studyLogs, studySubjects, tasks, workoutExercises,
} from "@/db/schema";
import { addDaysIso } from "@/lib/deadline-alert";
import { dayTotal, studyRoutineExtras, subjectStudyStats } from "@/lib/study-days";
import { vnDayStart } from "@/lib/vn-time";
import { ENGLISH_SUBJECT_ID, EXCLUDED_ACTIONS, SOURCE_TOWER, WORLD_LOOKBACK_DAYS, type Tower } from "./config";
import { toVnDays, type FinanceMonth, type LaiDoRoutine, type WorkoutLog } from "./rules";

export type WorldData = {
  today: string;
  /** Mọi ngày VN có hoạt động trong cửa sổ (đã loại hành động tự động). */
  activeDays: string[];
  /** Ngày VN có hoạt động theo tòa. */
  towerDays: Record<Tower, string[]>;
  laiDoRoutines: LaiDoRoutine[];
  workoutLogs: WorkoutLog[];
  streakEnglish: number;
  /** Ngày VN đọc xong của sách READ (để Thư Đồng lọc theo năm). */
  booksFinished: string[];
  financeMonths: FinanceMonth[];
  /** Phút Tiếng Anh hôm nay + mục tiêu ngày của môn (null khi chưa có môn Tiếng Anh của user). */
  englishToday: { minutes: number; goal: number | null } | null;
  /** Việc chưa xong đến hạn hôm nay hoặc quá hạn, hạn sớm nhất trước (tối đa 20). */
  dueTasks: Array<{ title: string; dueDate: string }>;
};

const VN_DATE = (col: unknown) => sql<string>`to_char((${col}) at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;

/** Chỉ dùng trong kiểm thử: thay id môn Tiếng Anh (mặc định ENGLISH_SUBJECT_ID). Route không truyền ⇒ không thể đổi qua HTTP. */
export type WorldLoadOptions = { englishSubjectId?: string | null };

export async function loadWorldData(userId: string, today: string, opts: WorldLoadOptions = {}): Promise<WorldData> {
  const englishId = opts.englishSubjectId !== undefined ? opts.englishSubjectId : ENGLISH_SUBJECT_ID;
  const from = addDaysIso(today, -WORLD_LOOKBACK_DAYS);
  const fromTs = vnDayStart(from);
  const fromNaive = fromTs.toISOString().replace("T", " ").slice(0, 19); // so với cột timestamp không tz (giờ UTC)

  const [acts, rLogs, rows, sDays, cardDays, sleepDays, pubs, docs, hls, months] = await Promise.all([
    // activity_logs: (nguồn, ngày VN) duy nhất — dùng index (user_id, source, created_at)
    db.selectDistinct({ source: activityLogs.source, d: VN_DATE(activityLogs.createdAt) }).from(activityLogs)
      .where(and(eq(activityLogs.userId, userId), gte(activityLogs.createdAt, fromTs), notInArray(activityLogs.action, [...EXCLUDED_ACTIONS]))),
    // routine_logs của mọi routine (kể cả đã lưu trữ) + tổng giây bài DURATION của mỗi buổi
    db.select({
      routineId: routineLogs.routineId, logDate: routineLogs.logDate, kind: routines.kind, durationMinutes: routineLogs.durationMinutes,
      exerciseSeconds: sql<number>`coalesce((select sum(${workoutExercises.durationSeconds}) from ${workoutExercises}
        where ${workoutExercises.routineLogId} = ${routineLogs.id} and ${workoutExercises.measure} = 'DURATION'), 0)::int`,
    }).from(routineLogs).innerJoin(routines, eq(routines.id, routineLogs.routineId))
      .where(and(eq(routines.userId, userId), gte(routineLogs.logDate, from))),
    db.select().from(routines).where(eq(routines.userId, userId)),
    db.selectDistinct({ d: studyLogs.logDate }).from(studyLogs).where(and(eq(studyLogs.userId, userId), gte(studyLogs.logDate, from))),
    db.selectDistinct({ d: VN_DATE(studyCardReviews.reviewedAt) }).from(studyCardReviews)
      .where(and(eq(studyCardReviews.userId, userId), gte(studyCardReviews.reviewedAt, fromTs))),
    db.select({ d: sleepLogs.date }).from(sleepLogs).where(and(eq(sleepLogs.userId, userId), gte(sleepLogs.date, from))),
    db.select({ status: publications.status, dateAdded: publications.dateAdded, dateStarted: publications.dateStarted, dateFinished: publications.dateFinished }).from(publications),
    db.select({ createdAt: documents.createdAt, updatedAt: documents.updatedAt }).from(documents).where(gte(documents.updatedAt, fromNaive)),
    db.select({ createdAt: highlights.createdAt }).from(highlights).where(gte(highlights.createdAt, fromNaive)),
    db.select({ id: projects.id, startDate: projects.startDate, endDate: projects.endDate }).from(projects)
      .where(and(eq(projects.userId, userId), eq(projects.type, "FINANCE"))),
  ]);

  // ---- routine (Lái Đò) ----
  const studyRows = rows.filter((r) => r.kind === "STUDY");
  const studyExtras = await studyRoutineExtras(db, studyRows, today, WORLD_LOOKBACK_DAYS);
  const logDatesByRoutine = new Map<string, string[]>();
  for (const l of rLogs) logDatesByRoutine.set(l.routineId, [...(logDatesByRoutine.get(l.routineId) ?? []), l.logDate]);
  const laiDoRoutines: LaiDoRoutine[] = rows.map((r) => {
    const extra = r.kind === "STUDY" ? studyExtras.get(r.id) : undefined;
    return {
      id: r.id,
      weekdays: r.weekdays,
      createdDate: toVnDays([r.createdAt])[0],
      archivedDate: r.archivedAt ? toVnDays([r.archivedAt])[0] : null,
      required: r.kind !== "STUDY" || (extra?.goalMinutes ?? null) !== null,
      doneDates: r.kind === "STUDY" ? extra?.doneDates ?? [] : logDatesByRoutine.get(r.id) ?? [],
    };
  });
  const workoutLogs: WorkoutLog[] = rLogs.filter((l) => l.kind === "WORKOUT")
    .map((l) => ({ logDate: l.logDate, durationMinutes: l.durationMinutes, exerciseSeconds: Number(l.exerciseSeconds) }));

  // ---- chuỗi Tiếng Anh (Trà Sư, Cá Chép) — theo id môn trong config, chỉ khi môn thuộc user ----
  let streakEnglish = 0;
  let englishToday: WorldData["englishToday"] = null;
  if (englishId) {
    const subj = await db.select().from(studySubjects).where(and(eq(studySubjects.id, englishId), eq(studySubjects.userId, userId)));
    if (subj.length) {
      streakEnglish = (await subjectStudyStats(db, userId, subj, today)).get(englishId)?.streak ?? 0;
      englishToday = { minutes: await dayTotal(db, englishId, today), goal: subj[0].dailyGoalMinutes };
    }
  }

  // ---- tháng tài chính (Bà Chúa Kho) ----
  const monthIds = months.map((m) => m.id);
  const [budgets, spent] = monthIds.length
    ? await Promise.all([
      db.select({ projectId: financeBudgets.projectId, categoryId: financeBudgets.categoryId, limitAmount: financeBudgets.limitAmount }).from(financeBudgets)
        .where(and(eq(financeBudgets.userId, userId), inArray(financeBudgets.projectId, monthIds))),
      db.select({ projectId: financeTransactions.projectId, categoryId: financeTransactions.categoryId, total: sql<string>`coalesce(sum(${financeTransactions.amount}), 0)` })
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.projectId, monthIds), eq(financeTransactions.kind, "EXPENSE")))
        .groupBy(financeTransactions.projectId, financeTransactions.categoryId),
    ])
    : [[], []];
  const financeMonths: FinanceMonth[] = months.map((m) => ({
    startDate: m.startDate,
    endDate: m.endDate,
    budgets: budgets.filter((b) => b.projectId === m.id),
    spent: spent.filter((s) => s.projectId === m.id),
  }));

  // ---- ngày có hoạt động + theo tòa ----
  const towerDays: Record<Tower, Set<string>> = { nghisu: new Set(), tangkinh: new Set(), tradinh: new Set(), kieulau: new Set() };
  const all = new Set<string>();
  for (const a of acts) { all.add(a.d); const t = SOURCE_TOWER[a.source]; if (t) towerDays[t].add(a.d); }
  for (const l of rLogs) { all.add(l.logDate); towerDays.nghisu.add(l.logDate); }
  for (const s of sDays) { all.add(s.d); towerDays.tradinh.add(s.d); }
  for (const c of cardDays) { all.add(c.d); towerDays.tradinh.add(c.d); }
  for (const s of sleepDays) all.add(s.d);
  const tkc = toVnDays([...pubs.flatMap((p) => [p.dateAdded, p.dateStarted, p.dateFinished]), ...docs.flatMap((d) => [d.createdAt, d.updatedAt]), ...hls.map((h) => h.createdAt)]);
  for (const d of tkc) if (d >= from) towerDays.tangkinh.add(d);

  return {
    today,
    activeDays: [...all].filter((d) => d >= from && d <= today).sort(),
    towerDays: Object.fromEntries(Object.entries(towerDays).map(([k, v]) => [k, [...v].filter((d) => d <= today).sort()])) as Record<Tower, string[]>,
    laiDoRoutines,
    workoutLogs,
    streakEnglish,
    // mỗi sách một ngày (KHÔNG bỏ trùng: hai sách xong cùng ngày là hai sách)
    englishToday,
    dueTasks: await db.select({ title: tasks.title, dueDate: tasks.dueDate }).from(tasks)
      .where(and(eq(tasks.userId, userId), ne(tasks.status, "DONE"), isNotNull(tasks.dueDate), lte(tasks.dueDate, today)))
      .orderBy(asc(tasks.dueDate), asc(tasks.createdAt)).limit(20) as Array<{ title: string; dueDate: string }>,
    booksFinished: pubs.filter((p) => p.status === "READ" && p.dateFinished).flatMap((p) => toVnDays([p.dateFinished])),
    financeMonths,
  };
}

