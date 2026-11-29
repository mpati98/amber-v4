// Trạng thái Âm Dương Giới cho GET /api/world/state: đánh giá luật (thuần, evaluateWorld) + ghi Môn Khách mới mời (buildWorldState).
// Đã mời thì giữ: không bao giờ xoá dòng user_characters, kể cả khi luật không còn đạt.
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs, userCharacters } from "@/db/schema";
import { logActivity } from "@/lib/activity-log";
import { loadKieuLauAlerts } from "@/lib/kieu-lau-alerts";
import { vnToday } from "@/lib/vn-time";
import { ALWAYS_PRESENT, CHARACTERS, MOVED_IN_ACTION, type CharacterId, type Tower } from "./config";
import { direct, type DirectorLine } from "./director";
import { loadWorldData, type WorldData, type WorldLoadOptions } from "./load";
import {
  baChuaKho, carpProgress, carpStage, cuoi, daysSince, fog, giong, laiDo, oTao, thuDong, traSu, workoutDayMinutes, type Progress,
} from "./rules";

export type Evaluation = {
  streakEnglish: number;
  carpStage: 1 | 2 | 3;
  fog: Record<Tower, number>;
  /** Môn Khách đạt điều kiện mời lúc này (không gồm amber / cá chép luôn có mặt, không gồm cuoi). */
  met: Set<CharacterId>;
  progress: Record<CharacterId, Progress | null>;
  cuoi: { present: boolean; stayedEarned: boolean };
};

/** Thuần: dữ liệu thô → kết quả luật. */
export function evaluateWorld(d: WorldData): Evaluation {
  const year = Number(d.today.slice(0, 4));
  const r = {
    ongTao: oTao(d.activeDays, d.today),
    laiDo: laiDo(d.laiDoRoutines, d.today),
    giong: giong(workoutDayMinutes(d.workoutLogs), d.today),
    traSu: traSu(d.streakEnglish),
    thuDong: thuDong(d.booksFinished, year),
    baChuaKho: baChuaKho(d.financeMonths, d.today),
  };
  const c = cuoi(d.activeDays, d.today);
  const met = new Set<CharacterId>((Object.keys(r) as Array<keyof typeof r>).filter((k) => r[k].met));
  const fogOf = (t: Tower) => fog(daysSince(d.towerDays[t].at(-1), d.today));
  return {
    streakEnglish: d.streakEnglish,
    carpStage: carpStage(d.streakEnglish),
    fog: { nghisu: fogOf("nghisu"), tangkinh: fogOf("tangkinh"), tradinh: fogOf("tradinh"), kieulau: fogOf("kieulau") },
    met,
    progress: {
      amber: null,
      ongTao: r.ongTao.progress, laiDo: r.laiDo.progress, giong: r.giong.progress, traSu: r.traSu.progress,
      thuDong: r.thuDong.progress, baChuaKho: r.baChuaKho.progress,
      cuoi: c.progress,
      caChep: carpProgress(d.streakEnglish),
    },
    cuoi: { present: c.present, stayedEarned: c.stayedEarned },
  };
}

export type WorldState = {
  today: string;
  streakEnglish: number;
  carpStage: 1 | 2 | 3;
  fog: Record<Tower, number>;
  characters: Array<{ id: CharacterId; name: string; unlocked: boolean; unlockedAt: string | null; progress: Progress | null }>;
  cuoi: { present: boolean; stayed: boolean };
  newlyUnlocked: CharacterId[];
  /** Câu chủ động (tối đa một mỗi lần gọi, lib/world/director.ts) — client chọn câu chữ bằng pickLines. */
  line: DirectorLine | null;
};

const NAME = new Map(CHARACTERS.map((c) => [c.id, c.name]));

/** Tải + đánh giá + ghi Môn Khách mới (ON CONFLICT DO NOTHING; chỉ dòng vừa chèn vào newlyUnlocked và được ghi hoạt động ở Kiều Lâu). */
export async function buildWorldState(userId: string, now: Date = new Date(), opts: WorldLoadOptions = {}): Promise<WorldState> {
  const today = vnToday(now);
  const data = await loadWorldData(userId, today, opts);
  const ev = evaluateWorld(data);
  const toInsert = [...ev.met, ...(ev.cuoi.stayedEarned ? ["cuoi" as const] : [])];

  const newly = toInsert.length
    ? await db.transaction(async (tx) => {
      const ins = await tx.insert(userCharacters)
        .values(toInsert.map((characterId) => ({ userId, characterId, meta: { progress: ev.progress[characterId] } })))
        .onConflictDoNothing({ target: [userCharacters.userId, userCharacters.characterId] })
        .returning({ characterId: userCharacters.characterId });
      for (const { characterId } of ins) {
        await logActivity({
          userId, source: "KIEU_LAU", action: MOVED_IN_ACTION,
          title: `${NAME.get(characterId as CharacterId) ?? characterId} đã dọn đến trạch viện`,
          metadata: { characterId },
        }, (values) => tx.insert(activityLogs).values(values));
      }
      return ins.map((r) => r.characterId as CharacterId);
    })
    : [];

  const rows = await db.select({ characterId: userCharacters.characterId, unlockedAt: userCharacters.unlockedAt, meta: userCharacters.meta }).from(userCharacters)
    .where(eq(userCharacters.userId, userId));
  // dòng "amber" chỉ giữ meta (ngày đã chào sáng) — Amber luôn có mặt, không phải Môn Khách được mời
  const unlocked = new Map(rows.filter((r) => !ALWAYS_PRESENT.has(r.characterId as CharacterId)).map((r) => [r.characterId, r.unlockedAt.toISOString()]));
  const stayed = unlocked.has("cuoi");
  const cuoiState = { present: !stayed && ev.cuoi.present, stayed };

  // ---- đạo diễn: tối đa một câu chủ động ----
  const metaOf = (r: (typeof rows)[number]) => (r.meta ?? {}) as Record<string, unknown>;
  const vnMin = vnMinuteOf(now);
  const director = direct({
    today, vnMinute: vnMin,
    invited: rows.filter((r) => unlocked.has(r.characterId)).map((r) => ({ id: r.characterId as CharacterId, unlockedAt: r.unlockedAt.toISOString(), introducedAt: (metaOf(r).introducedAt as string) ?? null })),
    cuoi: cuoiState,
    greetedOn: (metaOf(rows.find((r) => r.characterId === "amber") ?? ({ meta: null } as (typeof rows)[number])).greetedOn as string) ?? null,
    fog: ev.fog,
    streakEnglish: ev.streakEnglish,
    englishToday: data.englishToday,
    // hạn hôm nay: giờ còn tới hết ngày VN (làm tròn lên); quá hạn: không có số giờ
    dueTasks: data.dueTasks.map((t) => ({ ...t, hoursLeft: t.dueDate === today ? Math.ceil((24 * 60 - vnMin) / 60) : null })),
    kieuLauAlerts: (await loadKieuLauAlerts(userId, now).catch(() => [])).length,
  });
  let line = director.line;
  // ghi hiệu ứng có điều kiện: hai lần gọi song song thì chỉ một lần "giành" được câu ra mắt / chào sáng, lần kia không nói gì
  if (director.effect && "introduce" in director.effect) {
    const won = await db.update(userCharacters)
      .set({ meta: sql`coalesce(${userCharacters.meta}, '{}'::jsonb) || ${JSON.stringify({ introducedAt: now.toISOString() })}::jsonb` })
      .where(and(eq(userCharacters.userId, userId), eq(userCharacters.characterId, director.effect.introduce), sql`(${userCharacters.meta} ->> 'introducedAt') is null`))
      .returning({ id: userCharacters.id });
    if (!won.length) line = null;
  } else if (director.effect && "greet" in director.effect) {
    const g = director.effect.greet;
    const won = await db.insert(userCharacters).values({ userId, characterId: "amber", meta: { greetedOn: g } })
      .onConflictDoUpdate({
        target: [userCharacters.userId, userCharacters.characterId],
        set: { meta: sql`coalesce(${userCharacters.meta}, '{}'::jsonb) || ${JSON.stringify({ greetedOn: g })}::jsonb` },
        setWhere: sql`(${userCharacters.meta} ->> 'greetedOn') is distinct from ${g}`,
      })
      .returning({ id: userCharacters.id });
    if (!won.length) line = null;
  }

  return {
    today,
    streakEnglish: ev.streakEnglish,
    carpStage: ev.carpStage,
    fog: ev.fog,
    characters: CHARACTERS.map(({ id, name }) => ({
      id, name,
      unlocked: ALWAYS_PRESENT.has(id) || unlocked.has(id),
      unlockedAt: unlocked.get(id) ?? null,
      progress: ev.progress[id],
    })),
    // present chỉ tính khi Cuội chưa ở lại
    cuoi: cuoiState,
    newlyUnlocked: newly,
    line,
  };
}

/** Phút trong ngày theo giờ VN (UTC+7, không giờ mùa hè). */
export function vnMinuteOf(at: Date): number {
  const vn = new Date(at.getTime() + 7 * 3600_000);
  return vn.getUTCHours() * 60 + vn.getUTCMinutes();
}
