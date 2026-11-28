// Trạng thái Âm Dương Giới cho GET /api/world/state: đánh giá luật (thuần, evaluateWorld) + ghi Môn Khách mới mời (buildWorldState).
// Đã mời thì giữ: không bao giờ xoá dòng user_characters, kể cả khi luật không còn đạt.
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs, userCharacters } from "@/db/schema";
import { logActivity } from "@/lib/activity-log";
import { vnToday } from "@/lib/vn-time";
import { ALWAYS_PRESENT, CHARACTERS, MOVED_IN_ACTION, type CharacterId, type Tower } from "./config";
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
};

const NAME = new Map(CHARACTERS.map((c) => [c.id, c.name]));

/** Tải + đánh giá + ghi Môn Khách mới (ON CONFLICT DO NOTHING; chỉ dòng vừa chèn vào newlyUnlocked và được ghi hoạt động ở Kiều Lâu). */
export async function buildWorldState(userId: string, now: Date = new Date(), opts: WorldLoadOptions = {}): Promise<WorldState> {
  const today = vnToday(now);
  const ev = evaluateWorld(await loadWorldData(userId, today, opts));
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

  const rows = await db.select({ characterId: userCharacters.characterId, unlockedAt: userCharacters.unlockedAt }).from(userCharacters)
    .where(eq(userCharacters.userId, userId));
  const unlocked = new Map(rows.map((r) => [r.characterId, r.unlockedAt.toISOString()]));
  const stayed = unlocked.has("cuoi");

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
    cuoi: { present: !stayed && ev.cuoi.present, stayed },
    newlyUnlocked: newly,
  };
}
