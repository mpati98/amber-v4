// Vượt ngân sách theo từng mục (danh mục) của một tháng tài chính. Hàm thuần — dùng chung cho cảnh báo Kiều Lâu
// (/api/kieu-lau/notifications) và luật mời Bà Chúa Kho (lib/world/rules.ts). Test: finance-budget.test.ts.

export type BudgetLimit = { categoryId: string; limitAmount: string | number };
/** Tổng chi theo danh mục (categoryId null = giao dịch chưa phân loại, không khớp ngân sách nào). Tiền numeric có thể là chuỗi. */
export type CategorySpend = { categoryId: string | null; total: string | number };

/** Các ngân sách bị vượt (chi > hạn mức; bằng hạn mức thì chưa vượt), giữ thứ tự của `budgets`. */
export function exceededBudgets<B extends BudgetLimit>(budgets: B[], spentRows: CategorySpend[]): Array<{ budget: B; spent: number; limit: number }> {
  const spentByCategory = new Map(spentRows.map((r) => [r.categoryId, Number(r.total)]));
  const out: Array<{ budget: B; spent: number; limit: number }> = [];
  for (const b of budgets) {
    const spent = spentByCategory.get(b.categoryId) ?? 0;
    const limit = Number(b.limitAmount);
    if (spent > limit) out.push({ budget: b, spent, limit });
  }
  return out;
}
