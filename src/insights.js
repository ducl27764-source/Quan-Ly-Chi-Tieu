// "AI nội bộ": tự phân tích dữ liệu của người dùng, không gọi dịch vụ AI bên ngoài.
import { supabase } from "./supabaseClient";

const CATS = {
  food: "Ăn uống", daily: "Chi tiêu hàng ngày", clothes: "Quần áo", cosmetics: "Mỹ phẩm",
  social: "Phí giao lưu", health: "Y tế", education: "Giáo dục", electricity: "Tiền điện",
  travel: "Đi lại", phone: "Phí liên lạc", rent: "Tiền nhà", other: "Khác",
  salary: "Lương", bonus: "Thưởng", invest: "Đầu tư", other_in: "Thu khác",
};
const catName = (id) => CATS[id] || "Khác";
const fmt = (n) => (n < 0 ? "-" : "") + new Intl.NumberFormat("vi-VN").format(Math.abs(Math.round(n))) + "đ";
const pad = (n) => String(n).padStart(2, "0");
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const curMonth = () => todayStr().slice(0, 7);
const prevOf = (m) => { const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo - 2, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const daysIn = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };
const label = (m) => { const [y, mo] = m.split("-"); return `tháng ${parseInt(mo, 10)}/${y}`; };
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
const daysUntil = (s) => {
  if (!s) return null;
  const t = new Date(s + "T00:00:00");
  if (isNaN(t)) return null;
  const n = new Date(); n.setHours(0, 0, 0, 0);
  return Math.round((t - n) / 864e5);
};

// ── Đọc dữ liệu của chính người dùng (đã được bảo vệ bằng Row Level Security) ──
async function pages(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
const loadTx = (m) => pages(() =>
  supabase.from("transactions").select("date,amount,type,category,note")
    .gte("date", `${m}-01`).lte("date", `${m}-${pad(daysIn(m))}`).order("date").order("id"));
async function loadBalance() {
  const r = await pages(() => supabase.from("transactions").select("amount,type").order("id"));
  return r.reduce((s, t) => s + (t.type === "income" ? Number(t.amount) : -Number(t.amount)), 0);
}
async function loadBudgets() {
  const { data, error } = await supabase.from("budgets").select("category,limit_amount");
  if (error) throw error;
  return data.map((b) => ({ category: b.category, limit: Number(b.limit_amount) }));
}
async function loadDebts() {
  const { data, error } = await supabase.from("debts").select("name,remaining,due_date,type").order("created_at");
  if (error) throw error;
  return data.map((d) => ({ name: d.name, remaining: Number(d.remaining), due: d.due_date, type: d.type }));
}

// ── Tính toán ──
const sum = (tx, type) => tx.filter((t) => t.type === type).reduce((s, t) => s + Number(t.amount), 0);
const catTotals = (tx, type = "expense") => {
  const m = {};
  tx.filter((t) => t.type === type).forEach((t) => { m[t.category] = (m[t.category] || 0) + Number(t.amount); });
  return m;
};
const ranked = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const arrow = (d) => (d > 0 ? "tăng" : d < 0 ? "giảm" : "không đổi");

const MENU = "Mình trả lời được các câu như:\n• Tháng này tôi chi nhiều nhất vào đâu?\n• So sánh với tháng trước\n• Dự báo cuối tháng\n• Lời khuyên tiết kiệm\n• Ngân sách của tôi thế nào?\n• Tôi đang nợ ai, ai nợ tôi?\n• Số dư của tôi là bao nhiêu?\n• Thu nhập tháng này";
const NO_DATA = (m) => `Chưa có giao dịch nào trong ${label(m)}. Hãy thêm vài khoản thu chi rồi hỏi lại nhé! 📝`;

async function topSpending(m) {
  const tx = await loadTx(m);
  const exp = sum(tx, "expense");
  if (!exp) return `Chưa có khoản chi nào trong ${label(m)}. 📝`;
  const lines = ranked(catTotals(tx)).slice(0, 3)
    .map(([id, v], i) => `${i + 1}. ${catName(id)}: ${fmt(v)} (${Math.round((v / exp) * 100)}%)`);
  const big = tx.filter((t) => t.type === "expense").sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  return `💸 Chi tiêu ${label(m)}: ${fmt(exp)}\n${lines.join("\n")}\nKhoản chi lớn nhất: ${big.note || catName(big.category)} (${fmt(Number(big.amount))}, ngày ${big.date.slice(8)}/${big.date.slice(5, 7)}).`;
}

async function compare(m) {
  const pm = prevOf(m);
  const [tx, ptx] = await Promise.all([loadTx(m), loadTx(pm)]);
  if (!tx.length && !ptx.length) return NO_DATA(m);
  const exp = sum(tx, "expense"), pexp = sum(ptx, "expense");
  const inc = sum(tx, "income"), pinc = sum(ptx, "income");
  const line = (name, a, b) => {
    const d = a - b;
    return `• ${name}: ${fmt(a)} (${arrow(d)}${d ? " " + fmt(Math.abs(d)) : ""}${b ? `, ${Math.abs(Math.round((d / b) * 100))}%` : ""})`;
  };
  const cur = catTotals(tx), prev = catTotals(ptx);
  const ids = [...new Set([...Object.keys(cur), ...Object.keys(prev)])];
  const deltas = ids.map((id) => [id, (cur[id] || 0) - (prev[id] || 0)]).sort((a, b) => b[1] - a[1]);
  const up = deltas.filter(([, d]) => d > 0).slice(0, 2).map(([id, d]) => `${catName(id)} +${fmt(d)}`);
  const down = deltas.filter(([, d]) => d < 0).slice(-2).reverse().map(([id, d]) => `${catName(id)} -${fmt(-d)}`);
  const note = m === curMonth() ? `\n(Tháng này mới đến ngày ${new Date().getDate()} nên số liệu chưa đầy đủ.)` : "";
  return `📊 So sánh ${label(m)} với ${label(pm)}\n${line("Chi tiêu", exp, pexp)}\n${line("Thu nhập", inc, pinc)}\n${line("Còn lại", inc - exp, pinc - pexp)}`
    + (up.length ? `\n⬆️ Chi tăng nhiều: ${up.join(", ")}` : "")
    + (down.length ? `\n⬇️ Chi giảm: ${down.join(", ")}` : "") + note;
}

async function forecast(m) {
  if (m !== curMonth()) return "Dự báo chỉ áp dụng cho tháng hiện tại. Hãy chuyển về tháng này ở tab Lịch hoặc Báo cáo rồi hỏi lại nhé. 📅";
  const [tx, budgets] = await Promise.all([loadTx(m), loadBudgets()]);
  const exp = sum(tx, "expense"), inc = sum(tx, "income");
  if (!exp) return "Chưa có khoản chi nào trong tháng này để dự báo. 📝";
  const day = new Date().getDate(), total = daysIn(m);
  const proj = (exp / day) * total;
  let out = `🔮 Dự báo cuối tháng (theo tốc độ chi đến ngày ${day}/${total}):\n• Chi trung bình: ${fmt(exp / day)}/ngày\n• Dự kiến tổng chi: ${fmt(proj)}`;
  if (inc) out += `\n• Thu nhập đã ghi: ${fmt(inc)} → ${inc - proj >= 0 ? "dự kiến còn lại" : "dự kiến thiếu"} ${fmt(Math.abs(inc - proj))}`;
  const cats = catTotals(tx);
  const risky = budgets
    .filter((b) => ((cats[b.category] || 0) / day) * total > b.limit)
    .map((b) => `${catName(b.category)} (dự kiến ${fmt(((cats[b.category] || 0) / day) * total)}/${fmt(b.limit)})`);
  if (risky.length) out += `\n⚠️ Có thể vượt ngân sách: ${risky.join("; ")}`;
  return out + "\n(Ước tính theo tốc độ chi hiện tại; khoản chi cố định như tiền nhà có thể làm số liệu lệch.)";
}

async function advice(m) {
  const [tx, budgets, debts] = await Promise.all([loadTx(m), loadBudgets(), loadDebts()]);
  const inc = sum(tx, "income"), exp = sum(tx, "expense");
  if (!inc && !exp) return NO_DATA(m);
  const tips = [];
  if (inc) {
    const rate = Math.round(((inc - exp) / inc) * 100);
    tips.push(rate >= 20
      ? `✅ Bạn tiết kiệm được ${rate}% thu nhập, đạt mốc 20% thường được khuyên.`
      : rate >= 0
        ? `📈 Bạn đang tiết kiệm ${rate}% thu nhập. Mục tiêu hợp lý là khoảng 20%: cần giảm chi thêm ${fmt(Math.max(0, exp - inc * 0.8))}.`
        : `🚨 Chi tiêu đang vượt thu nhập ${fmt(exp - inc)}. Hãy cắt các khoản không thiết yếu trước.`);
  } else {
    tips.push("ℹ️ Tháng này chưa ghi thu nhập nên chưa tính được tỷ lệ tiết kiệm.");
  }
  const cats = catTotals(tx);
  const r = ranked(cats);
  if (r.length && exp && r[0][1] / exp >= 0.35) {
    tips.push(`🔎 ${catName(r[0][0])} chiếm ${Math.round((r[0][1] / exp) * 100)}% chi tiêu (${fmt(r[0][1])}), đây là chỗ dễ tiết kiệm nhất.`);
  }
  const over = budgets.filter((b) => (cats[b.category] || 0) > b.limit).map((b) => catName(b.category));
  if (over.length) tips.push(`🚨 Đã vượt ngân sách: ${over.join(", ")}.`);
  const noBudget = r.find(([id]) => !budgets.some((b) => b.category === id));
  if (noBudget) tips.push(`💼 Nên đặt ngân sách cho "${catName(noBudget[0])}" ở tab Ngân sách để được cảnh báo sớm.`);
  const late = debts.filter((d) => d.type === "owed" && d.remaining > 0 && (daysUntil(d.due) ?? 1) < 0);
  if (late.length) tips.push(`⏰ Có ${late.length} khoản nợ đã quá hạn, hãy ưu tiên thanh toán để tránh phí phạt.`);
  tips.push("💡 Mẹo: chuyển một phần lương vào tiết kiệm ngay khi nhận, thay vì để cuối tháng mới tính.");
  return `📝 Gợi ý cho ${label(m)}:\n${tips.join("\n")}`;
}

async function budgetStatus(m) {
  const [tx, budgets] = await Promise.all([loadTx(m), loadBudgets()]);
  if (!budgets.length) return "Bạn chưa đặt ngân sách nào. Vào tab Ngân sách để đặt hạn mức cho từng danh mục, mình sẽ theo dõi giúp bạn. 💼";
  const cats = catTotals(tx);
  const rows = budgets
    .map((b) => ({ b, s: cats[b.category] || 0, p: Math.round(((cats[b.category] || 0) / b.limit) * 100) }))
    .sort((a, b) => b.p - a.p)
    .map(({ b, s, p }) => `${p > 100 ? "🚨" : p >= 80 ? "⚠️" : "✅"} ${catName(b.category)}: ${fmt(s)}/${fmt(b.limit)} (${p}%)`);
  return `💼 Ngân sách ${label(m)}:\n${rows.join("\n")}`;
}

async function debtStatus() {
  const debts = (await loadDebts()).filter((d) => d.remaining > 0);
  if (!debts.length) return "Bạn không có khoản vay nợ nào đang mở. 🎉";
  const owed = debts.filter((d) => d.type === "owed"), lent = debts.filter((d) => d.type === "lent");
  const total = (a) => a.reduce((s, d) => s + d.remaining, 0);
  const line = (d) => {
    const n = daysUntil(d.due);
    const when = n === null ? "" : n < 0 ? ` — quá hạn ${-n} ngày ⚠️` : n === 0 ? " — hạn hôm nay ⚠️" : n <= 7 ? ` — còn ${n} ngày ⚠️` : ` — hạn ${d.due}`;
    return `• ${d.name}: ${fmt(d.remaining)}${when}`;
  };
  let out = "💸 Vay nợ:";
  if (owed.length) out += `\n🔴 Bạn cần trả ${fmt(total(owed))}:\n${owed.map(line).join("\n")}`;
  if (lent.length) out += `\n🟢 Người khác nợ bạn ${fmt(total(lent))}:\n${lent.map(line).join("\n")}`;
  return out;
}

async function balanceInfo(m) {
  const [bal, tx] = await Promise.all([loadBalance(), loadTx(m)]);
  const inc = sum(tx, "income"), exp = sum(tx, "expense");
  return `💰 Số dư tích lũy: ${fmt(bal)}\n${label(m)}: thu ${fmt(inc)}, chi ${fmt(exp)}, còn lại ${fmt(inc - exp)}.`;
}

async function incomeInfo(m) {
  const tx = await loadTx(m);
  const inc = sum(tx, "income");
  if (!inc) return `Chưa có khoản thu nào trong ${label(m)}. 📝`;
  const rows = ranked(catTotals(tx, "income")).map(([id, v]) => `• ${catName(id)}: ${fmt(v)}`);
  return `💰 Thu nhập ${label(m)}: ${fmt(inc)}\n${rows.join("\n")}`;
}

// ── Nhận diện câu hỏi bằng từ khóa (gõ không dấu vẫn hiểu) ──
async function answer(question, m) {
  const clean = norm(question);
  if (!clean) return MENU;
  const T = " " + clean + " ";
  const has = (...ws) => ws.some((w) => T.includes(" " + w + " "));
  if (has("so sanh", "thang truoc", "thang vua roi")) return compare(m);
  if (has("du bao", "cuoi thang", "du kien", "uoc tinh")) return forecast(m);
  if (has("ngan sach")) return budgetStatus(m);
  if (has("no", "vay", "khoan no", "con no", "tra no")) return debtStatus();
  if (has("so du", "con bao nhieu", "tai san")) return balanceInfo(m);
  if (has("thu nhap", "luong", "tien vao")) return incomeInfo(m);
  if (has("tiet kiem", "loi khuyen", "khuyen", "goi y", "giam chi")) return advice(m);
  if (has("nhieu nhat", "vao dau", "danh muc", "chi tieu")) return topSpending(m);
  if (has("xin chao", "chao", "hello", "hi")) return "Xin chào! 👋 " + MENU;
  return "Mình chưa hiểu câu hỏi này. " + MENU;
}

// App.jsx gọi fetch("/api/chat"); hàm này thay cho fetch đó để trả lời ngay trong app.
export async function localFetch(url, options = {}) {
  if (typeof url !== "string" || !url.endsWith("/api/chat")) return globalThis.fetch(url, options);
  let text;
  try {
    const body = JSON.parse(options.body || "{}");
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const last = msgs.length ? msgs[msgs.length - 1].content : "";
    const mm = /Tháng đang xem (\d{4}-\d{2})/.exec(body.context || "");
    text = await answer(last, mm ? mm[1] : curMonth());
  } catch (e) {
    console.error(e);
    text = "Mình chưa đọc được dữ liệu của bạn lúc này. Hãy kiểm tra mạng rồi thử lại nhé.";
  }
  return new Response(JSON.stringify({ text }), { status: 200, headers: { "Content-Type": "application/json" } });
}
