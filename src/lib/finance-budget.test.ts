// Test vượt ngân sách theo mục — chạy: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { exceededBudgets } from "./finance-budget";

const B = (id: string, categoryId: string, limitAmount: string | number) => ({ id, categoryId, limitAmount, category: { name: id } });

test("chi > hạn mức mới là vượt; bằng hạn mức thì chưa", () => {
  const r = exceededBudgets([B("an", "c1", "100.00"), B("xe", "c2", "50.00"), B("nha", "c3", 10)], [
    { categoryId: "c1", total: "100.00" }, { categoryId: "c2", total: "50.01" }, { categoryId: "c3", total: 0 },
  ]);
  assert.deepEqual(r.map((x) => [x.budget.id, x.spent, x.limit]), [["xe", 50.01, 50]]);
});

test("mục chưa chi = 0; giao dịch chưa phân loại (categoryId null) không khớp ngân sách nào", () => {
  assert.deepEqual(exceededBudgets([B("an", "c1", "1")], [{ categoryId: null, total: "999" }]), []);
  assert.deepEqual(exceededBudgets([], [{ categoryId: "c1", total: "5" }]), []);
});

test("giữ thứ tự ngân sách, trả nguyên đối tượng ngân sách (route Kiều Lâu đọc b.id, b.category)", () => {
  const budgets = [B("b", "c2", "1"), B("a", "c1", "1")];
  const r = exceededBudgets(budgets, [{ categoryId: "c1", total: "2" }, { categoryId: "c2", total: "3" }]);
  assert.equal(r[0].budget, budgets[0]);
  assert.deepEqual(r.map((x) => x.budget.category.name), ["b", "a"]);
});

// Bản sao NGUYÊN VĂN logic inline cũ của /api/kieu-lau/notifications (trước 28/11/2026) — chứng minh hành vi không đổi.
function legacyAlerts(budgets: ReturnType<typeof B>[], spentRows: Array<{ categoryId: string | null; total: string }>, financeId: string) {
  const alerts: Array<{ id: string; kind: string; title: string; detail: string; href: string }> = [];
  const spentByCategory = new Map(spentRows.map((r) => [r.categoryId, Number(r.total)]));
  for (const b of budgets) {
    const spent = spentByCategory.get(b.categoryId) ?? 0;
    const limit = Number(b.limitAmount);
    if (spent > limit) alerts.push({ id: `budget:${b.id}`, kind: "BUDGET_EXCEEDED", title: `Vượt ngân sách "${b.category?.name ?? "?"}"`, detail: `${spent} / ${limit}`, href: `/finance/${financeId}` });
  }
  return alerts;
}
function newAlerts(budgets: ReturnType<typeof B>[], spentRows: Array<{ categoryId: string | null; total: string }>, financeId: string) {
  return exceededBudgets(budgets, spentRows).map(({ budget: b, spent, limit }) => (
    { id: `budget:${b.id}`, kind: "BUDGET_EXCEEDED", title: `Vượt ngân sách "${b.category?.name ?? "?"}"`, detail: `${spent} / ${limit}`, href: `/finance/${financeId}` }));
}

test("route Kiều Lâu: 500 bộ dữ liệu ngẫu nhiên (hạt giống cố định) cho cảnh báo giống hệt logic cũ", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 500; k++) {
    const cats = ["c1", "c2", "c3", "c4"];
    const budgets = cats.filter(() => rnd() < 0.7).map((c, i) => B(`b${i}`, c, (Math.round(rnd() * 1000) * 1000).toFixed(2)));
    const spent = [...cats, null].filter(() => rnd() < 0.8).map((c) => ({ categoryId: c, total: (Math.round(rnd() * 1000) * 1000).toFixed(2) }));
    assert.deepEqual(newAlerts(budgets, spent, "m1"), legacyAlerts(budgets, spent, "m1"));
  }
});
