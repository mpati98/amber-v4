import { NextResponse } from "next/server";
import { withAuth } from "@/lib/withAuth";
import { buildWorldState } from "@/lib/world/state";

// Trạng thái Âm Dương Giới: Môn Khách đã mời / tiến độ, sương từng tòa, dạng cá chép, Chú Cuội. Luật tính lười lúc gọi (không cron);
// Môn Khách vừa đạt được ghi user_characters + một hoạt động ở Kiều Lâu. Xem lib/world/*.
export const GET = withAuth(async (_req, userId) => {
  return NextResponse.json(await buildWorldState(userId));
});
