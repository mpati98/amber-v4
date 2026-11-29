import { NextResponse } from "next/server";
import { withAuth } from "@/lib/withAuth";
import { db } from "@/db";
import { loadKieuLauAlerts } from "@/lib/kieu-lau-alerts";

export const GET = withAuth(async (_req, userId) => {
  // Cảnh báo tính lúc gọi (lib/kieu-lau-alerts.ts) + 20 hoạt động gần nhất
  const alerts = await loadKieuLauAlerts(userId, new Date());

  const recentActivity = await db.query.activityLogs.findMany({
    where: (a, { eq: eqOp }) => eqOp(a.userId, userId),
    orderBy: (a, { desc }) => desc(a.createdAt),
    limit: 20,
  });

  return NextResponse.json({ alerts, recentActivity });
});
