import { relations, sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// Enum đổi tên từ "DocumentType" (Prisma) sang "document_type" — 5 giá trị
// giữ nguyên thứ tự thật trong DB.
export const documentType = pgEnum("document_type", ["TEXT", "CHECKLIST", "MINDMAP", "IMAGE", "FILE"]);

// Enum đổi tên từ "PublicationFormat"/"PublicationStatus" (Prisma) sang
// snake_case — giá trị giữ nguyên thứ tự thật trong DB.
export const publicationFormat = pgEnum("publication_format", ["PHYSICAL", "EBOOK", "AUDIOBOOK"]);
export const publicationStatus = pgEnum("publication_status", ["TO_READ", "READING", "READ", "ABANDONED"]);

// Việc hằng ngày: CHECK = tick tay; WORKOUT = ghi buổi tập (phút + danh sách bài).
// STUDY = việc học theo môn (Trà Đình), không dùng routine_logs — xem study_logs.
export const routineKind = pgEnum("routine_kind", ["CHECK", "WORKOUT", "STUDY"]);
// Cách đo một bài tập: số lần / số hiệp × số lần / thời lượng.
export const exerciseMeasure = pgEnum("exercise_measure", ["REPS", "SETS_REPS", "DURATION"]);

// Học tập (Trà Đình): trạng thái khóa học và lý do chưa đủ mục tiêu trong ngày.
export const studyCourseStatus = pgEnum("study_course_status", ["WISHLIST", "QUEUED", "ACTIVE", "DONE"]);
export const studyReasonCode = pgEnum("study_reason_code", ["BUSY", "TIRED", "AWAY", "OTHER"]);
// Loại buổi học: LESSON = học bài (khóa/phần), CARD_REVIEW = phút ôn thẻ từ vựng (không khóa, không phần).
export const studyLogActivity = pgEnum("study_log_activity", ["LESSON", "CARD_REVIEW", "PRACTICE"]);

// Thẻ từ vựng (Trà Đình): giai đoạn ôn, mức đánh giá, loại thẻ, nguồn thẻ trong kế hoạch ngày.
export const studyCardStage = pgEnum("study_card_stage", ["NEW", "LEARNING", "WEEKLY", "MONTHLY", "QUARTERLY"]);
export const studyCardRating = pgEnum("study_card_rating", ["NOT_YET", "REVIEW_AGAIN", "REMEMBERED"]);
export const studyCardKind = pgEnum("study_card_kind", ["PHRASAL_VERB", "COLLOCATION", "IDIOM", "PATTERN", "EXPRESSION"]);
export const studyCardBucket = pgEnum("study_card_bucket", ["DUE", "NEW", "HARD", "RANDOM"]);

// ============================================================
// Bảng (định nghĩa hết trước — mọi relations() dồn xuống cuối file
// để tránh lỗi TDZ khi 1 bảng tham chiếu tới bảng định nghĩa sau nó)
// ============================================================

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  passwordHash: text("password_hash").notNull(),
  // Giới hạn thử mật khẩu theo người dùng (lib/password-guard.ts): đếm lần sai, khoá tới pw_locked_until.
  pwFailedCount: integer("pw_failed_count").notNull().default(0),
  pwLockedUntil: timestamp("pw_locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Refresh token cho Flutter/mobile JWT auth — mỗi row là 1 refresh token đã
// hash (rotation: login/refresh tạo row mới, refresh cũ bị xóa ngay).
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("refresh_tokens_token_hash_unique").on(table.tokenHash)]
);

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  color: varchar("color", { length: 32 }),
  // "STANDARD" (dự án task thông thường) | "FINANCE" (tháng) | "PRACTICE" (buổi luyện Trà Đình) | ... mở rộng tự do
  type: varchar("type", { length: 32 }).notNull().default("STANDARD"),
  // Chu kỳ của dự án — dùng cho project có vòng đời rõ ràng (Finance: 1 tháng)
  startDate: date("start_date"),
  endDate: date("end_date"),
  // Mục tiêu của dự án (văn bản tự do)
  goal: text("goal"),
  // ACTIVE | PAUSED | DONE
  status: varchar("status", { length: 16 }).notNull().default("ACTIVE"),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Kết quả then chốt (KR) của dự án. AUTO: tiến độ đếm từ các việc gắn vào KR;
// MANUAL: nhập tay current / target kèm đơn vị.
export const keyResults = pgTable(
  "key_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    mode: varchar("mode", { length: 16 }).notNull().default("MANUAL"), // AUTO | MANUAL
    unit: varchar("unit", { length: 32 }),
    target: integer("target").notNull().default(0),
    current: integer("current").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("key_results_project_id_idx").on(table.projectId)]
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    krId: uuid("kr_id").references(() => keyResults.id, { onDelete: "set null" }),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    // PREP (chuẩn bị) | IN_PROGRESS (đang thực thi) | REVIEW (thẩm định) | DONE (hoàn thành)
    status: varchar("status", { length: 32 }).notNull().default("PREP"),
    importance: integer("importance").notNull(),
    urgency: integer("urgency").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(15),
    // Giờ thực tế (phút) nhập khi đóng việc — chỉ làm hao Thể lực, KHÔNG quyết định thưởng (thưởng theo duration_minutes).
    actualMinutes: integer("actual_minutes"),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    prepLeadDays: integer("prep_lead_days"),
    // Chuỗi RRULE (RFC 5545) cho task lặp lại — null nghĩa là task chỉ xảy ra 1 lần.
    rrule: text("rrule"),
    isMilestone: boolean("is_milestone").notNull().default(false),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    notifyDeadline: boolean("notify_deadline").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tasks_kr_id_idx").on(table.krId),
    check("tasks_actual_minutes_check", sql`${table.actualMinutes} is null or ${table.actualMinutes} between 0 and 14400`),
  ]
);

// Checklist con của một việc — tick hết không tự chuyển việc sang DONE.
export const checklistItems = pgTable(
  "checklist_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 500 }).notNull(),
    done: boolean("done").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("checklist_items_task_id_idx").on(table.taskId)]
);

// Việc hằng ngày — không thuộc dự án. weekdays: 1 = thứ Hai … 7 = Chủ nhật.
export const routines = pgTable("routines", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  kind: routineKind("kind").notNull().default("CHECK"),
  weekdays: integer("weekdays").array().notNull().default([1, 2, 3, 4, 5, 6, 7]),
  // Chỉ dùng với kind = STUDY: môn học mà việc này theo dõi.
  studySubjectId: uuid("study_subject_id").references(() => studySubjects.id, { onDelete: "set null" }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Mỗi dòng = một ngày đã làm routine đó (tick tay hoặc ghi buổi tập).
// id riêng để workout_exercises tham chiếu; (routine_id, log_date) vẫn duy nhất.
export const routineLogs = pgTable(
  "routine_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routineId: uuid("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    logDate: date("log_date").notNull(),
    durationMinutes: integer("duration_minutes"),
    // Lúc ghi (migration 0019) — để kinh tế xếp buổi tập đúng giờ trong ngày. Dòng cũ null (sổ cái coi như 21:30 VN).
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [uniqueIndex("routine_logs_routine_id_log_date_key").on(table.routineId, table.logDate)]
);

// Bài tập trong một buổi tập (routine kind = WORKOUT). Xoá log thì xoá theo.
export const workoutExercises = pgTable(
  "workout_exercises",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routineLogId: uuid("routine_log_id")
      .notNull()
      .references(() => routineLogs.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    name: text("name").notNull(),
    measure: exerciseMeasure("measure").notNull(),
    sets: integer("sets"),
    reps: integer("reps"),
    durationSeconds: integer("duration_seconds"),
  },
  (table) => [index("workout_exercises_routine_log_id_idx").on(table.routineLogId)]
);

export const taskOccurrences = pgTable("task_occurrences", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id")
    .notNull()
    .references(() => tasks.id, { onDelete: "cascade" }),
  occurrenceDate: date("occurrence_date").notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

// ===== Quản lý tài chính cá nhân (dự án đặc biệt, type = "FINANCE") =====

export const financeAccounts = pgTable("finance_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(), // "Ví tiền mặt", "Vietcombank", "Momo"
  type: varchar("type", { length: 32 }).notNull(), // CASH | BANK | E_WALLET | CREDIT_CARD
  currentBalance: numeric("current_balance", { precision: 14, scale: 2 }).notNull().default("0"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const financeCategories = pgTable("finance_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  icon: varchar("icon", { length: 32 }), // emoji, ví dụ "🍜"
  kind: varchar("kind", { length: 16 }).notNull(), // INCOME | EXPENSE
});

export const financeTransactions = pgTable("finance_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }), // dự án tài chính (tháng) mà giao dịch này thuộc về
  // Dự án (STANDARD) mà giao dịch được gắn vào để xem thu-chi theo dự án; xoá dự án thì giao dịch ở lại sổ chung.
  linkedProjectId: uuid("linked_project_id").references(() => projects.id, { onDelete: "set null" }),
  accountId: uuid("account_id")
    .notNull()
    .references(() => financeAccounts.id, { onDelete: "cascade" }),
  categoryId: uuid("category_id").references(() => financeCategories.id, { onDelete: "set null" }),
  kind: varchar("kind", { length: 16 }).notNull(), // INCOME | EXPENSE
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(), // luôn dương, dấu quyết định bởi `kind`
  note: text("note"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("finance_transactions_linked_project_id_idx").on(table.linkedProjectId)]);

export const financeBudgets = pgTable("finance_budgets", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }), // ngân sách gắn theo dự án tháng
  categoryId: uuid("category_id")
    .notNull()
    .references(() => financeCategories.id, { onDelete: "cascade" }),
  limitAmount: numeric("limit_amount", { precision: 14, scale: 2 }).notNull(),
});

// Chụp tổng số dư tại thời điểm bắt đầu 1 dự án tài chính (tháng) — dùng để vẽ
// biến động số dư qua từng tháng mà không cần dò lại lịch sử giao dịch mỗi lần.
export const financeBalanceSnapshots = pgTable("finance_balance_snapshots", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  totalBalance: numeric("total_balance", { precision: 14, scale: 2 }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

// ===== Trà Đình — luyện tập tiếng Anh với AI (dự án đặc biệt, type = "PRACTICE") =====

export const practiceSessionDetails = pgTable("practice_session_details", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  mode: varchar("mode", { length: 32 }).notNull(), // CONVERSATION | EXAM_PREP | PROFESSIONAL
  summary: text("summary"), // AI tự tóm tắt buổi học sau khi kết thúc
});

export const practiceMessages = pgTable("practice_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  role: varchar("role", { length: 16 }).notNull(), // USER | ASSISTANT
  content: text("content").notNull(),
  audioUrl: text("audio_url"), // Vercel Blob URL nếu có ghi âm/TTS phát lại
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// 1 dòng / kỹ năng / user — cập nhật (không tạo mới) sau mỗi buổi luyện
export const skillScores = pgTable("skill_scores", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  skill: varchar("skill", { length: 32 }).notNull(), // GRAMMAR|VOCABULARY|LISTENING|SPEAKING|READING|WRITING
  cefrLevel: varchar("cefr_level", { length: 4 }), // A1-C2
  score: integer("score"), // 0-100, thang điểm nội bộ để so sánh tiến bộ theo thời gian
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ===== Trà Đình — Học tập (môn → khóa học → phần; nhật ký học theo ngày) =====

// Môn học. review_weekdays: 1 = thứ Hai … 7 = Chủ nhật (ngày ôn mặc định = Chủ nhật).
export const studySubjects = pgTable(
  "study_subjects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    dailyGoalMinutes: integer("daily_goal_minutes"), // null = không đặt mục tiêu
    videoMinutesPerDay: integer("video_minutes_per_day").notNull().default(40),
    reviewWeekdays: integer("review_weekdays").array().notNull().default([7]),
    cardDailyQuota: integer("card_daily_quota").notNull().default(20), // số thẻ khác nhau tối đa mỗi ngày
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("study_subjects_card_daily_quota_check", sql`${table.cardDailyQuota} between 1 and 20`),
    check("study_subjects_daily_goal_minutes_check", sql`${table.dailyGoalMinutes} between 1 and 1440`),
    check("study_subjects_video_minutes_per_day_check", sql`${table.videoMinutesPerDay} between 1 and 1440`),
  ]
);

export const studyCourses = pgTable("study_courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id")
    .notNull()
    .references(() => studySubjects.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  instructor: varchar("instructor", { length: 255 }),
  platform: varchar("platform", { length: 255 }),
  url: text("url"),
  status: studyCourseStatus("status").notNull().default("QUEUED"),
  queuePosition: integer("queue_position"),
  targetPrice: text("target_price"),
  note: text("note"),
  baselineFinishDate: date("baseline_finish_date"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  // Xoá mềm: có giá trị = khóa nằm trong Thùng rác (30 ngày rồi xoá hẳn).
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const studyCourseSections = pgTable(
  "study_course_sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => studyCourses.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("study_course_sections_course_id_position_key").on(table.courseId, table.position),
    check("study_course_sections_duration_minutes_check", sql`${table.durationMinutes} >= 0`),
  ]
);

// Mỗi dòng = một buổi học trong ngày (log_date theo giờ VN). Xoá khóa học thì giữ log (course_id → null).
export const studyLogs = pgTable(
  "study_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => studySubjects.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").references(() => studyCourses.id, { onDelete: "set null" }),
    logDate: date("log_date").notNull(),
    minutes: integer("minutes").notNull(),
    note: text("note"),
    activity: studyLogActivity("activity").notNull().default("LESSON"),
    // Chỉ có với activity = PRACTICE: phiên chat luyện AI đã ghi phút (mỗi phiên tối đa một buổi). Xoá phiên thì giữ log.
    practiceSessionId: uuid("practice_session_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("study_logs_subject_id_log_date_idx").on(table.subjectId, table.logDate),
    uniqueIndex("study_logs_practice_session_id_key").on(table.practiceSessionId),
    // Tên FK đặt tay: tên tự sinh dài hơn 63 ký tự (giới hạn định danh của Postgres).
    foreignKey({ columns: [table.practiceSessionId], foreignColumns: [practiceSessionDetails.projectId], name: "study_logs_practice_session_id_fk" }).onDelete("set null"),
    check("study_logs_minutes_check", sql`${table.minutes} between 1 and 1440`),
  ]
);

// Các phần được học trong một buổi; marked_done = buổi đó đánh dấu xong phần.
export const studyLogSections = pgTable(
  "study_log_sections",
  {
    logId: uuid("log_id")
      .notNull()
      .references(() => studyLogs.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => studyCourseSections.id, { onDelete: "cascade" }),
    markedDone: boolean("marked_done").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.logId, table.sectionId], name: "study_log_sections_log_id_section_id_pk" })]
);

// Lý do một ngày chưa đủ mục tiêu — tối đa 1 lý do / môn / ngày.
export const studyDayReasons = pgTable(
  "study_day_reasons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => studySubjects.id, { onDelete: "cascade" }),
    reasonDate: date("reason_date").notNull(),
    code: studyReasonCode("code").notNull(),
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("study_day_reasons_subject_id_reason_date_key").on(table.subjectId, table.reasonDate)]
);

// Thẻ từ vựng: một cụm từ + nghĩa tiếng Anh + câu ví dụ. phrase_key = cụm đã chuẩn hoá (chống trùng trong môn).
// due_at null khi stage = NEW. Xoá buổi học nguồn thì giữ thẻ (source_log_id → null).
export const studyCards = pgTable(
  "study_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => studySubjects.id, { onDelete: "cascade" }),
    sourceLogId: uuid("source_log_id").references(() => studyLogs.id, { onDelete: "set null" }),
    phrase: varchar("phrase", { length: 255 }).notNull(),
    phraseKey: varchar("phrase_key", { length: 255 }).notNull(),
    meaning: text("meaning").notNull(),
    example: text("example").notNull(),
    note: text("note"),
    pronunciation: text("pronunciation"),
    kind: studyCardKind("kind").notNull(),
    topics: text("topics").array().notNull().default([]),
    stage: studyCardStage("stage").notNull().default("NEW"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    reviewCount: integer("review_count").notNull().default(0),
    notYetCount: integer("not_yet_count").notNull().default(0),
    lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
    suspended: boolean("suspended").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("study_cards_subject_id_phrase_key_key").on(table.subjectId, table.phraseKey),
    index("study_cards_user_id_due_at_idx").on(table.userId, table.dueAt),
  ]
);

// Mọi lượt đánh giá thẻ (kể cả ôn thêm) — nguồn cho thống kê nhóm khó.
export const studyCardReviews = pgTable(
  "study_card_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: uuid("card_id")
      .notNull()
      .references(() => studyCards.id, { onDelete: "cascade" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
    rating: studyCardRating("rating").notNull(),
    bucket: studyCardBucket("bucket").notNull(),
    stageBefore: studyCardStage("stage_before").notNull(),
    stageAfter: studyCardStage("stage_after").notNull(),
    dueAfter: timestamp("due_after", { withTimezone: true }),
  },
  (table) => [index("study_card_reviews_card_id_reviewed_at_idx").on(table.cardId, table.reviewedAt)]
);

// Kế hoạch thẻ của một ngày (plan_date theo giờ VN), tạo một lần khi mở hàng đợi lần đầu trong ngày.
export const studyCardDayPlanItems = pgTable(
  "study_card_day_plan_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => studySubjects.id, { onDelete: "cascade" }),
    planDate: date("plan_date").notNull(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => studyCards.id, { onDelete: "cascade" }),
    bucket: studyCardBucket("bucket").notNull(),
  },
  (table) => [uniqueIndex("study_card_day_plan_items_subject_id_plan_date_card_id_key").on(table.subjectId, table.planDate, table.cardId)]
);

// ===== Kiều Lâu — trung tâm thông báo + tin tức =====

// Nhật ký hành động dùng chung cho MỌI tòa — lịch sử vĩnh viễn, không phải cảnh báo
export const activityLogs = pgTable("activity_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 32 }).notNull(), // DU_AN | FINANCE | LEARN | TRA_DINH | KIEU_LAU | MUSIC
  action: varchar("action", { length: 64 }).notNull(), // "task.completed", "finance.transaction_created",...
  title: varchar("title", { length: 255 }).notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  // Sương theo tòa / ngày có hoạt động (lib/world/load.ts) quét theo (user, nguồn, thời điểm) — migration 0021
  index("activity_logs_user_id_source_created_at_idx").on(table.userId, table.source, table.createdAt),
]);

// Nguồn RSS quan tâm — chỉ lưu danh sách nguồn, KHÔNG lưu lịch sử bài viết
export const feedSources = pgTable("feed_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  url: text("url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Cache TẠM bài viết mới nhất — mỗi lần "làm mới" XÓA SẠCH cache cũ của
// nguồn đó rồi chèn lại bản mới. KHÔNG tích lũy lịch sử, không có tier lưu
// vĩnh viễn nào cả — đây chỉ là section nhỏ, không phải kho lưu trữ.
export const feedArticlesCache = pgTable("feed_articles_cache", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => feedSources.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 500 }).notNull(),
  url: text("url").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// Tệp nhạc người dùng tải lên Blob.
export const musicTracks = pgTable(
  "music_tracks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    artist: varchar("artist", { length: 255 }),
    blobUrl: text("blob_url").notNull(),
    blobPathname: text("blob_pathname").notNull().unique(),
    durationSeconds: integer("duration_seconds"),
    sizeBytes: integer("size_bytes").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("music_tracks_user_position_idx").on(table.userId, table.position),
    check("music_tracks_duration_seconds_check", sql`${table.durationSeconds} is null or ${table.durationSeconds} >= 0`),
    check("music_tracks_size_bytes_check", sql`${table.sizeBytes} > 0 and ${table.sizeBytes} <= 52428800`),
    check("music_tracks_position_check", sql`${table.position} >= 0`),
  ]
);

// ===== Tàng Kinh Các — Giai đoạn 1 gộp Prisma→Drizzle (Topic trước, đơn giản nhất) =====

// Bảng đổi tên từ "Topic" (Prisma) sang "topics" — id giữ kiểu text (cuid cũ,
// không default ở DB, Prisma sinh id ở app code) để tương thích dữ liệu hiện có,
// KHÔNG dùng uuid().defaultRandom() như các bảng Drizzle khác.
export const topics = pgTable(
  "topics",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
  },
  (table) => [
    // Vật lý là 1 UNIQUE INDEX thuần (Prisma tạo qua CREATE UNIQUE INDEX, không
    // phải UNIQUE CONSTRAINT) — dùng uniqueIndex() thay vì .unique() trên cột để
    // khớp đúng structure thật, tránh drizzle-kit generate báo diff giả sau này.
    uniqueIndex("topics_name_unique").on(table.name),
  ]
);

// Bảng đổi tên từ "ReadingGoal" (Prisma) sang "reading_goals" — id giữ kiểu
// text (cuid cũ, không default ở DB) như topics.
export const readingGoals = pgTable(
  "reading_goals",
  {
    id: text("id").primaryKey(),
    year: integer("year").notNull(),
    targetBooks: integer("targetBooks"),
    targetPages: integer("targetPages"),
    note: text("note"),
  },
  (table) => [
    // "ReadingGoal_year_key" cũng là UNIQUE INDEX thuần, không phải constraint
    // — bài học giống hệt topics.name.
    uniqueIndex("reading_goals_year_unique").on(table.year),
  ]
);

// Bảng đổi tên từ "Document" (Prisma) sang "documents" — id giữ kiểu text
// (cuid cũ, không default ở DB). createdAt/updatedAt là timestamp KHÔNG có
// timezone (khác mọi bảng Drizzle khác trong file — giữ nguyên đúng vật lý,
// không tự thêm withTimezone). tags là cột text chứa chuỗi JSON, không phải
// json/jsonb thật. topicId FK có ON UPDATE CASCADE thật ở DB (Prisma default
// codegen) nên khai rõ onUpdate ở đây, khác các FK khác trong file (vốn do
// chính Drizzle tạo, không có ON UPDATE CASCADE).
export const documents = pgTable("documents", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  type: documentType("type").notNull().default("TEXT"),
  content: text("content"),
  attachmentUrl: text("attachmentUrl"),
  tags: text("tags").notNull().default("[]"),
  pinned: boolean("pinned").notNull().default(false),
  sourceUrl: text("sourceUrl"),
  topicId: text("topicId").references(() => topics.id, { onDelete: "set null", onUpdate: "cascade" }),
  // Ghi chú theo khóa học (Trà Đình): mỗi khóa tối đa một tài liệu. Chỉ route courses/[id]/note-document được đặt cột này.
  // Xoá hẳn khóa → SET NULL (tài liệu còn nguyên).
  studyCourseId: uuid("study_course_id").references(() => studyCourses.id, { onDelete: "set null" }),
  createdAt: timestamp("createdAt", { mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "string" }).notNull(),
}, (table) => [
  uniqueIndex("documents_study_course_id_key").on(table.studyCourseId).where(sql`${table.studyCourseId} is not null`),
]);

// Bảng đổi tên từ "Publication" (Prisma) sang "publications" — id giữ kiểu
// text (cuid cũ, không default ở DB). Timestamp KHÔNG có timezone, giống
// documents (đã kiểm tra lại riêng, không giả định). "rating" không có
// CHECK constraint ở DB — validate 1-5 (nếu có) chỉ ở tầng ứng dụng, nên
// khai integer() thường, không ràng buộc range ở schema.
export const publications = pgTable("publications", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  author: text("author"),
  isbn: text("isbn"),
  coverUrl: text("coverUrl"),
  format: publicationFormat("format").notNull().default("PHYSICAL"),
  status: publicationStatus("status").notNull().default("TO_READ"),
  rating: integer("rating"),
  currentPage: integer("currentPage"),
  totalPages: integer("totalPages"),
  tags: text("tags").notNull().default("[]"),
  url: text("url"),
  review: text("review"),
  notes: text("notes"),
  dateAdded: timestamp("dateAdded", { mode: "string" }).notNull().defaultNow(),
  dateStarted: timestamp("dateStarted", { mode: "string" }),
  dateFinished: timestamp("dateFinished", { mode: "string" }),
});

// Bảng đổi tên từ "Highlight" (Prisma) sang "highlights" — publicationId
// BẮT BUỘC (khác documents.topicId nullable), FK có ON DELETE CASCADE thật
// ở DB (xóa publication sẽ xóa luôn highlight của nó, không phải SET NULL).
export const highlights = pgTable("highlights", {
  id: text("id").primaryKey(),
  publicationId: text("publicationId")
    .notNull()
    .references(() => publications.id, { onDelete: "cascade", onUpdate: "cascade" }),
  quote: text("quote").notNull(),
  page: integer("page"),
  note: text("note"),
  createdAt: timestamp("createdAt", { mode: "string" }).notNull().defaultNow(),
});

// ===== Liên hệ công khai — tin nhắn từ form trên portfolio (POST /api/public/contact) =====
// Không thuộc user nào (người gửi là khách). Không lưu IP thô: ip_hash =
// HMAC-SHA256(IP, AUTH_SECRET), chỉ để giới hạn tần suất theo người gửi.
export const contactMessages = pgTable(
  "contact_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    message: text("message").notNull(),
    ipHash: text("ip_hash").notNull(),
    emailStatus: text("email_status").notNull(), // sent | failed | skipped
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }), // Amber đánh dấu đã đọc
  },
  (table) => [
    index("contact_messages_ip_hash_created_at_idx").on(table.ipHash, table.createdAt),
    index("contact_messages_created_at_idx").on(table.createdAt),
  ]
);

// ===== Nhật ký lượt gọi mô hình của amber-brain — dữ liệu để dựng dataset fine-tune =====
// amber-brain sinh id (uuid) và đẩy lên qua POST /api/brain-logs/ingest; app Flutter chỉ đọc, đánh giá
// (feedback) và bật/tắt exclude_from_training — KHÔNG sửa nội dung log. Không có cơ chế tự xóa (chỉ cascade
// khi xóa user). outcome: unknown | accepted | corrected | rejected | retried. outcome_at là mốc đặt outcome
// gần nhất (brain hoặc app), bản mới hơn thắng khi hai bên cùng đặt.
export const agentLogs = pgTable(
  "agent_logs",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    sessionId: text("session_id"),
    turnIndex: integer("turn_index"),
    agent: varchar("agent", { length: 32 }).notNull(), // expense | web_search | chat | ...
    source: varchar("source", { length: 16 }).notNull().default("agent"), // agent | manual
    lang: varchar("lang", { length: 8 }), // vi | en | mixed
    modelName: text("model_name"),
    adapterVersion: text("adapter_version"),
    promptVersion: text("prompt_version"),
    userInput: text("user_input").notNull().default(""),
    retrievedContext: jsonb("retrieved_context"),
    messages: jsonb("messages"),
    tools: jsonb("tools"),
    rawOutput: text("raw_output"),
    parsedOutput: jsonb("parsed_output"),
    parseOk: boolean("parse_ok"),
    toolName: text("tool_name"),
    toolArgs: jsonb("tool_args"),
    toolResult: jsonb("tool_result"),
    toolOk: boolean("tool_ok"),
    error: text("error"),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    latencyMs: integer("latency_ms"),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    outcome: varchar("outcome", { length: 16 }).notNull().default("unknown"),
    outcomeAt: timestamp("outcome_at", { withTimezone: true }),
    correctedOutput: jsonb("corrected_output"),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    excludeFromTraining: boolean("exclude_from_training").notNull().default(false),
    // Tuyến xử lý của lượt: LOCAL (mô hình local tự xử lý) | CLOUD (hỏi Groq). null = dòng cũ / brain chưa gửi trường này.
    route: text("route"),
    cloudModel: text("cloud_model"), // model cloud đã dùng (chỉ có ý nghĩa khi route = CLOUD)
  },
  (table) => [
    index("agent_logs_user_created_at_idx").on(table.userId, table.createdAt),
    index("agent_logs_user_outcome_idx").on(table.userId, table.outcome),
    index("agent_logs_user_route_created_at_idx").on(table.userId, table.route, table.createdAt),
    check("agent_logs_route_check", sql`${table.route} in ('LOCAL', 'CLOUD')`), // null vượt qua CHECK: dòng cũ vẫn hợp lệ
  ]
);

// ===== Sinh lực — giấc ngủ tự ghi mỗi sáng (chỉ số Sinh lực của màn chủ 3D) =====
// 1 dòng / user / đêm; `date` = ngày thức dậy theo lịch VN ("YYYY-MM-DD"). Ghi lại cùng ngày là sửa.
export const sleepLogs = pgTable(
  "sleep_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    sleepMinutes: integer("sleep_minutes").notNull(),
    quality: integer("quality"), // 1 (rất tệ) … 5 (rất tốt), null = không đánh giá
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sleep_logs_user_id_date_key").on(table.userId, table.date),
    check("sleep_logs_sleep_minutes_check", sql`${table.sleepMinutes} between 0 and 1440`),
    check("sleep_logs_quality_check", sql`${table.quality} is null or ${table.quality} between 1 and 5`),
  ]
);

// ===== Kinh tế Âm Dương Giới (migration 0018) — xem lib/economy-*.ts =====
// Sự kiện là nguồn sự thật; ledger_entries là BẢN CHIẾU dựng lại từ sự kiện + bộ luật đang hiệu lực
// (sự kiện về muộn ⇒ xoá entry từ ngày đó trở đi rồi dựng lại). Số dư / chỉ số không lưu cứng.

export const economyEvents = pgTable(
  "economy_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Khoá có tiền tố nguồn: "amber-task:<id>:done", "study-log:<id>", "ats-task:<id>:done"…
    eventId: varchar("event_id", { length: 200 }).notNull(),
    type: varchar("type", { length: 64 }).notNull(),
    source: varchar("source", { length: 16 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    vnDate: date("vn_date").notNull(),
    data: jsonb("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("economy_events_user_id_event_id_key").on(table.userId, table.eventId),
    index("economy_events_user_id_vn_date_idx").on(table.userId, table.vnDate),
    check("economy_events_source_check", sql`${table.source} in ('auto', 'manual')`),
  ]
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    eventId: varchar("event_id", { length: 200 }).notNull(),
    ruleId: varchar("rule_id", { length: 64 }).notNull(),
    rulesVersion: integer("rules_version").notNull(),
    key: varchar("key", { length: 32 }).notNull(),
    // raw_amount = kết quả luật (sau hệ số manual); amount = phần thật sự áp sau trần ngày / sàn nợ / kẹp thể lực.
    rawAmount: numeric("raw_amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
    // Phạt ở chế độ bóng: amount = 0, raw_amount = mức phạt lẽ ra (migration 0019).
    shadow: boolean("shadow").notNull().default(false),
    source: varchar("source", { length: 16 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    vnDate: date("vn_date").notNull(),
  },
  (table) => [
    uniqueIndex("ledger_entries_user_id_event_id_rule_id_key_key").on(table.userId, table.eventId, table.ruleId, table.key),
    index("ledger_entries_user_id_vn_date_idx").on(table.userId, table.vnDate),
    // Xoá sự kiện (vd task mở lại) ⇒ entry của nó xoá theo.
    foreignKey({ columns: [table.userId, table.eventId], foreignColumns: [economyEvents.userId, economyEvents.eventId], name: "ledger_entries_event_fk" }).onDelete("cascade"),
    check("ledger_entries_key_check", sql`${table.key} in ('nguyen_te', 'stamina')`),
    check("ledger_entries_source_check", sql`${table.source} in ('auto', 'manual')`),
  ]
);

// Bộ luật theo phiên bản. Một bộ `active` / user; amber-brain chỉ được tạo `proposed`, người dùng phê chuẩn.
export const ruleSets = pgTable(
  "rule_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    yaml: text("yaml").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    proposedBy: varchar("proposed_by", { length: 16 }).notNull().default("user"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("rule_sets_user_id_version_key").on(table.userId, table.version),
    uniqueIndex("rule_sets_one_active_key").on(table.userId).where(sql`${table.status} = 'active'`),
    check("rule_sets_status_check", sql`${table.status} in ('active', 'proposed', 'retired', 'rejected')`),
    check("rule_sets_proposed_by_check", sql`${table.proposedBy} in ('user', 'brain')`),
  ]
);

// Check-in trưa / tối (sáng: giấc ngủ nằm ở sleep_logs, debuff mới ở debuffs). 1 dòng / user / ngày / mốc.
export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    slot: varchar("slot", { length: 16 }).notNull(),
    staminaSelf: integer("stamina_self"),
    exerciseMinutes: integer("exercise_minutes"),
    sportMinutes: integer("sport_minutes"),
    restDay: boolean("rest_day").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("check_ins_user_id_date_slot_key").on(table.userId, table.date, table.slot),
    check("check_ins_slot_check", sql`${table.slot} in ('noon', 'evening')`),
    check("check_ins_stamina_self_check", sql`${table.staminaSelf} is null or ${table.staminaSelf} between 1 and 5`),
    check("check_ins_exercise_minutes_check", sql`${table.exerciseMinutes} is null or ${table.exerciseMinutes} between 0 and 1440`),
    check("check_ins_sport_minutes_check", sql`${table.sportMinutes} is null or ${table.sportMinutes} between 0 and 1440`),
  ]
);

// Bệnh / trạng thái xấu: hiệu lực tới khi người dùng đánh dấu hết (ended_at). Debuff chỉ nới luật, không phạt thêm.
export const debuffs = pgTable(
  "debuffs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    level: varchar("level", { length: 16 }).notNull(),
    label: varchar("label", { length: 255 }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    index("debuffs_user_id_started_at_idx").on(table.userId, table.startedAt),
    check("debuffs_level_check", sql`${table.level} in ('light', 'medium', 'heavy')`),
    check("debuffs_ended_after_started_check", sql`${table.endedAt} is null or ${table.endedAt} >= ${table.startedAt}`),
  ]
);

// Phần thưởng thật do người dùng tự đặt (danh mục, giá Nguyên Tệ, giới hạn đổi mỗi tuần).
export const rewardItems = pgTable(
  "reward_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    price: integer("price").notNull(),
    weeklyLimit: integer("weekly_limit"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("reward_items_price_check", sql`${table.price} > 0`),
    check("reward_items_weekly_limit_check", sql`${table.weeklyLimit} is null or ${table.weeklyLimit} > 0`),
  ]
);

// Mỗi lần đổi thưởng ⇒ một sự kiện "redeem:<id>". Giữ giá lúc đổi (giá món có thể đổi sau).
export const redemptions = pgTable(
  "redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => rewardItems.id, { onDelete: "restrict" }),
    price: integer("price").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("redemptions_user_id_at_idx").on(table.userId, table.at)]
);

// Thẻ miễn phạt: mua trước (sự kiện "buy-card:<id>"), gắn vào một task sắp trễ. task_ref có tiền tố nguồn
// ("amber-task:<id>", "amber-task-occ:<id>:<ngày>", "ats-task:<id>"). Mỗi task tối đa một thẻ.
export const exemptionCards = pgTable(
  "exemption_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    price: integer("price").notNull(),
    boughtAt: timestamp("bought_at", { withTimezone: true }).notNull().defaultNow(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    taskRef: varchar("task_ref", { length: 200 }),
  },
  (table) => [
    uniqueIndex("exemption_cards_user_id_task_ref_key").on(table.userId, table.taskRef),
    check("exemption_cards_price_check", sql`${table.price} >= 0`),
    check("exemption_cards_used_check", sql`(${table.taskRef} is null) = (${table.usedAt} is null)`),
  ]
);

// ===== Task ats-app (migration 0020) — bản sao CHỈ ĐỌC, đồng bộ một chiều. Xem lib/ats-sync.ts =====
// Không có route ghi nào từ phía người dùng; status giữ nguyên giá trị gốc của ats (DOING | WAITING | DONE | null),
// ánh xạ sang trạng thái Amber chỉ lúc trả ra (lib/ats-tasks.ts).
export const atsTasks = pgTable(
  "ats_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    atsId: text("ats_id").notNull(),
    title: text("title").notNull(),
    status: varchar("status", { length: 16 }),
    dueDate: date("due_date"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    atsCreatedAt: timestamp("ats_created_at", { withTimezone: true }).notNull(),
    atsUpdatedAt: timestamp("ats_updated_at", { withTimezone: true }).notNull(),
    projectAtsId: text("project_ats_id"),
    projectName: text("project_name"),
    projectType: varchar("project_type", { length: 16 }),
    projectArchived: boolean("project_archived").notNull().default(false),
    // Amber tự ghi: lần đầu = ats_updated_at; sau đó chỉ đổi khi status khác bản đang lưu (ats không trả mốc đổi trạng thái).
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("ats_tasks_user_id_ats_id_key").on(table.userId, table.atsId)]
);

// Trạng thái đồng bộ theo (user, nguồn). `since` lấy từ serverTime của nguồn — KHÔNG dùng đồng hồ Amber.
export const syncCursors = pgTable(
  "sync_cursors",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: varchar("source", { length: 32 }).notNull(),
    since: timestamp("since", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastIdsCheckAt: timestamp("last_ids_check_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.source] })]
);

// Môn Khách đã được mời (Âm Dương Giới, migration 0021). Một dòng / (user, nhân vật); đã mời thì giữ, kể cả khi điều kiện không còn đạt.
// character_id = id phía client (amber-world: "laiDo", "giong"…); riêng Chú Cuội "ở lại" là "cuoi" (lúc chỉ "hiện" thì không ghi dòng).
export const userCharacters = pgTable(
  "user_characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    characterId: text("character_id").notNull(),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
    meta: jsonb("meta"),
  },
  (table) => [uniqueIndex("user_characters_user_id_character_id_key").on(table.userId, table.characterId)]
);

// ============================================================
// Relations — đặt sau CÙNG, sau khi mọi bảng đã được định nghĩa,
// để tránh lỗi "Cannot access 'X' before initialization" lúc runtime.
// ============================================================

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
  tasks: many(tasks),
  skillScores: many(skillScores),
  musicTracks: many(musicTracks),
}));

export const musicTracksRelations = relations(musicTracks, ({ one }) => ({
  user: one(users, { fields: [musicTracks.userId], references: [users.id] }),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  user: one(users, { fields: [projects.userId], references: [users.id] }),
  tasks: many(tasks),
  keyResults: many(keyResults),
  financeTransactions: many(financeTransactions),
  financeBudgets: many(financeBudgets),
  financeBalanceSnapshot: one(financeBalanceSnapshots, {
    fields: [projects.id],
    references: [financeBalanceSnapshots.projectId],
  }),
  practiceMessages: many(practiceMessages),
  practiceDetails: one(practiceSessionDetails, { fields: [projects.id], references: [practiceSessionDetails.projectId] }),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  user: one(users, { fields: [tasks.userId], references: [users.id] }),
  project: one(projects, { fields: [tasks.projectId], references: [projects.id] }),
  keyResult: one(keyResults, { fields: [tasks.krId], references: [keyResults.id] }),
  occurrences: many(taskOccurrences),
  checklistItems: many(checklistItems),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one }) => ({
  task: one(tasks, { fields: [checklistItems.taskId], references: [tasks.id] }),
}));

export const keyResultsRelations = relations(keyResults, ({ one, many }) => ({
  project: one(projects, { fields: [keyResults.projectId], references: [projects.id] }),
  tasks: many(tasks),
}));

export const taskOccurrencesRelations = relations(taskOccurrences, ({ one }) => ({
  task: one(tasks, { fields: [taskOccurrences.taskId], references: [tasks.id] }),
}));

export const financeAccountsRelations = relations(financeAccounts, ({ one, many }) => ({
  user: one(users, { fields: [financeAccounts.userId], references: [users.id] }),
  transactions: many(financeTransactions),
}));

export const financeCategoriesRelations = relations(financeCategories, ({ one, many }) => ({
  user: one(users, { fields: [financeCategories.userId], references: [users.id] }),
  transactions: many(financeTransactions),
  budgets: many(financeBudgets),
}));

export const financeTransactionsRelations = relations(financeTransactions, ({ one }) => ({
  user: one(users, { fields: [financeTransactions.userId], references: [users.id] }),
  project: one(projects, { fields: [financeTransactions.projectId], references: [projects.id] }),
  account: one(financeAccounts, { fields: [financeTransactions.accountId], references: [financeAccounts.id] }),
  category: one(financeCategories, { fields: [financeTransactions.categoryId], references: [financeCategories.id] }),
}));

export const financeBudgetsRelations = relations(financeBudgets, ({ one }) => ({
  user: one(users, { fields: [financeBudgets.userId], references: [users.id] }),
  project: one(projects, { fields: [financeBudgets.projectId], references: [projects.id] }),
  category: one(financeCategories, { fields: [financeBudgets.categoryId], references: [financeCategories.id] }),
}));

export const financeBalanceSnapshotsRelations = relations(financeBalanceSnapshots, ({ one }) => ({
  project: one(projects, { fields: [financeBalanceSnapshots.projectId], references: [projects.id] }),
}));

export const practiceSessionDetailsRelations = relations(practiceSessionDetails, ({ one }) => ({
  project: one(projects, { fields: [practiceSessionDetails.projectId], references: [projects.id] }),
}));

export const practiceMessagesRelations = relations(practiceMessages, ({ one }) => ({
  project: one(projects, { fields: [practiceMessages.projectId], references: [projects.id] }),
}));

export const skillScoresRelations = relations(skillScores, ({ one }) => ({
  user: one(users, { fields: [skillScores.userId], references: [users.id] }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, { fields: [activityLogs.userId], references: [users.id] }),
}));

export const feedSourcesRelations = relations(feedSources, ({ many }) => ({
  articles: many(feedArticlesCache),
}));

export const feedArticlesCacheRelations = relations(feedArticlesCache, ({ one }) => ({
  source: one(feedSources, { fields: [feedArticlesCache.sourceId], references: [feedSources.id] }),
}));

export const topicsRelations = relations(topics, ({ many }) => ({
  documents: many(documents),
}));

export const documentsRelations = relations(documents, ({ one }) => ({
  topic: one(topics, { fields: [documents.topicId], references: [topics.id] }),
  studyCourse: one(studyCourses, { fields: [documents.studyCourseId], references: [studyCourses.id] }),
}));

export const publicationsRelations = relations(publications, ({ many }) => ({
  highlights: many(highlights),
}));

export const highlightsRelations = relations(highlights, ({ one }) => ({
  publication: one(publications, { fields: [highlights.publicationId], references: [publications.id] }),
}));

// ----- Học tập (Trà Đình) -----

export const studySubjectsRelations = relations(studySubjects, ({ one, many }) => ({
  user: one(users, { fields: [studySubjects.userId], references: [users.id] }),
  courses: many(studyCourses),
  logs: many(studyLogs),
  dayReasons: many(studyDayReasons),
  routines: many(routines),
}));

export const studyCoursesRelations = relations(studyCourses, ({ one, many }) => ({
  user: one(users, { fields: [studyCourses.userId], references: [users.id] }),
  subject: one(studySubjects, { fields: [studyCourses.subjectId], references: [studySubjects.id] }),
  sections: many(studyCourseSections),
  logs: many(studyLogs),
}));

export const studyCourseSectionsRelations = relations(studyCourseSections, ({ one, many }) => ({
  course: one(studyCourses, { fields: [studyCourseSections.courseId], references: [studyCourses.id] }),
  logSections: many(studyLogSections),
}));

export const studyLogsRelations = relations(studyLogs, ({ one, many }) => ({
  user: one(users, { fields: [studyLogs.userId], references: [users.id] }),
  subject: one(studySubjects, { fields: [studyLogs.subjectId], references: [studySubjects.id] }),
  course: one(studyCourses, { fields: [studyLogs.courseId], references: [studyCourses.id] }),
  sections: many(studyLogSections),
}));

export const studyLogSectionsRelations = relations(studyLogSections, ({ one }) => ({
  log: one(studyLogs, { fields: [studyLogSections.logId], references: [studyLogs.id] }),
  section: one(studyCourseSections, { fields: [studyLogSections.sectionId], references: [studyCourseSections.id] }),
}));

export const studyDayReasonsRelations = relations(studyDayReasons, ({ one }) => ({
  user: one(users, { fields: [studyDayReasons.userId], references: [users.id] }),
  subject: one(studySubjects, { fields: [studyDayReasons.subjectId], references: [studySubjects.id] }),
}));

export const studyCardsRelations = relations(studyCards, ({ one, many }) => ({
  user: one(users, { fields: [studyCards.userId], references: [users.id] }),
  subject: one(studySubjects, { fields: [studyCards.subjectId], references: [studySubjects.id] }),
  sourceLog: one(studyLogs, { fields: [studyCards.sourceLogId], references: [studyLogs.id] }),
  reviews: many(studyCardReviews),
  planItems: many(studyCardDayPlanItems),
}));

export const studyCardReviewsRelations = relations(studyCardReviews, ({ one }) => ({
  user: one(users, { fields: [studyCardReviews.userId], references: [users.id] }),
  card: one(studyCards, { fields: [studyCardReviews.cardId], references: [studyCards.id] }),
}));

export const studyCardDayPlanItemsRelations = relations(studyCardDayPlanItems, ({ one }) => ({
  user: one(users, { fields: [studyCardDayPlanItems.userId], references: [users.id] }),
  subject: one(studySubjects, { fields: [studyCardDayPlanItems.subjectId], references: [studySubjects.id] }),
  card: one(studyCards, { fields: [studyCardDayPlanItems.cardId], references: [studyCards.id] }),
}));

export const routinesRelations = relations(routines, ({ one }) => ({
  studySubject: one(studySubjects, { fields: [routines.studySubjectId], references: [studySubjects.id] }),
}));
