// Cảnh báo Kiều Lâu (tính lúc gọi, không lưu DB): việc sắp / đã trễ hạn, vượt ngân sách tháng, chưa mở tháng tài chính.
// Dùng chung cho GET /api/kieu-lau/notifications và biến {count} của lời thoại Môn Khách (lib/world/load.ts).
import { db } from "@/db";
import { projects, tasks, financeTransactions, financeBudgets } from "@/db/schema";
import { eq, and, ne, isNotNull, sql } from "drizzle-orm";
import { formatVND } from "@/lib/currency";
import { vnMonthBounds, vnToday } from "@/lib/vn-time";
import { isDeadlineAlert } from "@/lib/deadline-alert";
import { exceededBudgets } from "@/lib/finance-budget";

export type KieuLauAlert = {
  id: string;
  kind: "TASK_DUE" | "BUDGET_EXCEEDED" | "FINANCE_MONTH_MISSING";
  title: string;
  detail?: string;
  href: string;
};

export async function loadKieuLauAlerts(userId: string, now: Date = new Date()): Promise<KieuLauAlert[]> {
  const alerts: KieuLauAlert[] = [];

  // Mốc ngày/tháng theo lịch VN — server chạy UTC, 0h–7h sáng VN vẫn là "hôm qua".
  const today = vnToday(now);

  // 1) Việc bật thông báo hạn: dueDate ≤ hôm nay + prepLeadDays (mặc định 3), chưa DONE.
  // Quá hạn vẫn hiện tới khi DONE. SQL lọc thô, điều kiện chính nằm ở isDeadlineAlert.
  const dueTasks = await db.query.tasks.findMany({
    where: and(eq(tasks.userId, userId), eq(tasks.notifyDeadline, true), ne(tasks.status, "DONE"), isNotNull(tasks.dueDate)),
  });
  for (const t of dueTasks.filter((t) => isDeadlineAlert(t, today))) {
    alerts.push({
      id: `task:${t.id}`,
      kind: "TASK_DUE",
      title: `Sắp/đã trễ hạn: "${t.title}"`,
      detail: t.dueDate ?? undefined,
      href: "/du-an",
    });
  }

  // 2) & 3) Project FINANCE tháng hiện tại — vượt ngân sách hoặc chưa bắt đầu tháng mới
  // Khớp đúng startDate mà POST /finance/projects tạo ra (cũng theo lịch VN).
  const { start } = vnMonthBounds(now);
  const currentFinance = await db.query.projects.findFirst({
    where: and(eq(projects.userId, userId), eq(projects.type, "FINANCE"), eq(projects.startDate, start)),
  });

  if (!currentFinance) {
    // Cho 3 ngày đầu tháng (theo lịch VN) rồi mới nhắc.
    if (Number(today.slice(8, 10)) > 3) {
      alerts.push({
        id: "finance:missing-month",
        kind: "FINANCE_MONTH_MISSING",
        title: "Chưa bắt đầu dự án tài chính cho tháng này",
        href: "/finance",
      });
    }
  } else {
    const budgets = await db.query.financeBudgets.findMany({
      where: eq(financeBudgets.projectId, currentFinance.id),
      with: { category: true },
    });
    if (budgets.length > 0) {
      const spentRows = await db
        .select({
          categoryId: financeTransactions.categoryId,
          total: sql<string>`coalesce(sum(${financeTransactions.amount}), 0)`,
        })
        .from(financeTransactions)
        .where(and(eq(financeTransactions.projectId, currentFinance.id), eq(financeTransactions.kind, "EXPENSE")))
        .groupBy(financeTransactions.categoryId);
      for (const { budget: b, spent, limit } of exceededBudgets(budgets, spentRows)) {
        alerts.push({
          id: `budget:${b.id}`,
          kind: "BUDGET_EXCEEDED",
          title: `Vượt ngân sách "${b.category?.name ?? "?"}"`,
          detail: `${formatVND(spent)} / ${formatVND(limit)}`,
          href: `/finance/${currentFinance.id}`,
        });
      }
    }
  }

  return alerts;
}
