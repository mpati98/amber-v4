// Cấu hình luật mời Môn Khách (Âm Dương Giới). Xem ../plan/mon-khach-tich-hop-ke-hoach.md mục 3.

/**
 * Môn Tiếng Anh: chuỗi học của môn này quyết định Lão Trà Sư và dạng Cá Chép. Xác định theo ID, KHÔNG đoán theo tên lúc chạy.
 * null ⇒ chuỗi = 0 (Trà Sư chưa mời, cá chép dạng 1).
 *
 * Cách tìm id: `select id, name from study_subjects where user_id = '<user>' order by created_at;` trên DB production
 * (chỉ đọc), lấy dòng môn tiếng Anh. Id dưới đây do chủ dự án cung cấp (29/11/2026). Neon DEV không có môn này ⇒ chuỗi 0 trên DEV;
 * e2e tiêm id môn tạm qua tham số `englishSubjectId` của loadWorldData / buildWorldState (route không bao giờ truyền).
 */
export const ENGLISH_SUBJECT_ID: string | null = "bf3b00c5-e9be-46d8-9be0-358887d2ecdd";

/**
 * activity_logs.action do hệ thống tự ghi (không phải người dùng thao tác) — bị loại khi tính ngày có hoạt động / sương.
 * - `ats.synced`: đồng bộ task ats-app (cron 06:00 VN và nút đồng bộ tay đều ghi cùng action)
 * - `study_course.purged_expired`: tự xoá hẳn khóa quá 30 ngày trong Thùng rác
 * - `mon_khach.moved_in`: "<tên> đã dọn đến trạch viện" do chính /api/world/state ghi
 */
export const EXCLUDED_ACTIONS: readonly string[] = ["ats.synced", "study_course.purged_expired", "mon_khach.moved_in"];
export const MOVED_IN_ACTION = "mon_khach.moved_in";

/** Số ngày nhìn lùi tối đa khi tính chuỗi / tuần / ngày có hoạt động. */
export const WORLD_LOOKBACK_DAYS = 400;

export type CharacterId = "amber" | "ongTao" | "laiDo" | "giong" | "traSu" | "thuDong" | "baChuaKho" | "cuoi" | "caChep";
export type Tower = "nghisu" | "tangkinh" | "tradinh" | "kieulau";

/** Đủ 9 Môn Khách theo thứ tự trả ra. id trùng id phía amber-world (cá chép: một id, dạng do carpStage). */
export const CHARACTERS: ReadonlyArray<{ id: CharacterId; name: string }> = [
  { id: "amber", name: "Amber" },
  { id: "ongTao", name: "Ông Táo" },
  { id: "laiDo", name: "Lái Đò" },
  { id: "giong", name: "Cậu Gióng" },
  { id: "traSu", name: "Lão Trà Sư" },
  { id: "thuDong", name: "Thư Đồng" },
  { id: "baChuaKho", name: "Bà Chúa Kho" },
  { id: "cuoi", name: "Chú Cuội" },
  { id: "caChep", name: "Cá Chép" },
];

/** Luôn có mặt, không ghi user_characters: Amber; Cá Chép (chuỗi 0 vẫn hiện dạng 1). */
export const ALWAYS_PRESENT: ReadonlySet<CharacterId> = new Set(["amber", "caChep"]);

/** activity_logs.source → tòa (sương). Nguồn khác (vd LAI) không thuộc tòa nào. */
export const SOURCE_TOWER: Readonly<Record<string, Tower>> = {
  DU_AN: "nghisu",
  FINANCE: "nghisu",
  LEARN: "tangkinh",
  TRA_DINH: "tradinh",
  KIEU_LAU: "kieulau",
  MUSIC: "kieulau",
};

export const THRESHOLDS = {
  oTaoDays: 30,
  giongDays: 7,
  giongMinutes: 30,
  traSuStreak: 30,
  thuDongBooks: 5,
  baChuaKhoMonths: 3,
  cuoiGap: 3, // present: hôm nay − ngày hoạt động gần nhất ≥ 3; khoảng trống lịch sử: ≥ 3 ngày không hoạt động
  cuoiStay: 14,
  fogFullDays: 5,
} as const;
