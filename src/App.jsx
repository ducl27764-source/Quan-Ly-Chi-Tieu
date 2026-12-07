import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import {
  PieChart, Pie, Cell, ResponsiveContainer,
  XAxis, YAxis, Tooltip, CartesianGrid, AreaChart, Area,
} from "recharts";
import { supabase } from "./supabaseClient";
import { AuthScreen, ResetPasswordScreen } from "./Auth";
import { localFetch as fetch } from "./insights";
// ─── THEME & DANH MỤC ────────────────────────────────────────────────────────
const P = "#F97316", PD = "#C2410C", PL = "#FFF7ED", PM = "#FED7AA";

const EXPENSE_CATS = [
  { id: "food",        name: "Ăn uống",            icon: "🍜", color: "#EF4444" },
  { id: "daily",       name: "Chi tiêu hàng ngày", icon: "🛒", color: "#3B82F6" },
  { id: "clothes",     name: "Quần áo",            icon: "👗", color: "#8B5CF6" },
  { id: "cosmetics",   name: "Mỹ phẩm",            icon: "💄", color: "#EC4899" },
  { id: "social",      name: "Phí giao lưu",       icon: "🎉", color: "#F59E0B" },
  { id: "health",      name: "Y tế",               icon: "🏥", color: "#10B981" },
  { id: "education",   name: "Giáo dục",           icon: "📚", color: "#06B6D4" },
  { id: "electricity", name: "Tiền điện",          icon: "⚡", color: "#EAB308" },
  { id: "travel",      name: "Đi lại",             icon: "🚗", color: "#6366F1" },
  { id: "phone",       name: "Phí liên lạc",       icon: "📱", color: "#14B8A6" },
  { id: "rent",        name: "Tiền nhà",           icon: "🏠", color: "#F97316" },
  { id: "other",       name: "Khác",               icon: "📌", color: "#6B7280" },
];
const INCOME_CATS = [
  { id: "salary",   name: "Lương",   icon: "💰", color: "#10B981" },
  { id: "bonus",    name: "Thưởng",  icon: "🎁", color: "#F59E0B" },
  { id: "invest",   name: "Đầu tư",  icon: "📈", color: "#3B82F6" },
  { id: "other_in", name: "Khác",    icon: "💵", color: "#6B7280" },
];
const ALL_CATS = [...EXPENSE_CATS, ...INCOME_CATS];
const getCat = (id) => ALL_CATS.find((c) => c.id === id) || EXPENSE_CATS[11];

const DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const MONTHS = ["Tháng 1","Tháng 2","Tháng 3","Tháng 4","Tháng 5","Tháng 6","Tháng 7","Tháng 8","Tháng 9","Tháng 10","Tháng 11","Tháng 12"];
const GREETING = { role: "assistant", content: "👋 Xin chào! Mình là trợ lý phân tích tài chính. Bạn hỏi về chi tiêu, so sánh tháng, dự báo, ngân sách, vay nợ hay lời khuyên tiết kiệm nhé! 💰" };
const EMPTY_DEBT = { name: "", amount: "", dueDate: "", type: "owed", note: "" };

// ─── TIỆN ÍCH ────────────────────────────────────────────────────────────────
const fmt = (n) => (n < 0 ? "-" : "") + new Intl.NumberFormat("vi-VN").format(Math.abs(n)) + "đ";
const fmtS = (n) => {
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1000000) return s + (a / 1000000).toFixed(1).replace(/\.0$/, "") + "tr";
  if (a >= 1000) return s + Math.round(a / 1000) + "k";
  return s + a + "đ";
};
const fmtInput = (v) => {
  const raw = String(v).replace(/[^0-9]/g, "").slice(0, 12);
  return raw ? new Intl.NumberFormat("vi-VN").format(parseInt(raw, 10)) : "";
};
const parseAmt = (s) => parseInt(String(s).replace(/[^0-9]/g, ""), 10) || 0;

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDay = () => ymd(new Date());
const toMonth = () => toDay().slice(0, 7);
function shiftMonth(base, delta) {
  const [y, m] = base.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
const monthLabel = (m) => { const [y, mo] = m.split("-"); return `${MONTHS[parseInt(mo, 10) - 1]} ${y}`; };
function daysUntil(s) {
  if (!s) return null;
  const t = new Date(s + "T00:00:00");
  if (isNaN(t)) return null;
  const n = new Date(); n.setHours(0, 0, 0, 0);
  return Math.round((t - n) / 864e5);
}
const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 3) | 8).toString(16);
      });

// ─── AI TỰ PHÂN LOẠI (khớp nguyên từ, ưu tiên cụm dài nhất, gõ không dấu cũng nhận) ──
const strip = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const norm = (s) => strip(s).replace(/[^a-z0-9&]+/g, " ").trim();
const EXPENSE_KW = {
  food:        ["ăn","cơm","phở","bún","cafe","café","cà phê","trà sữa","trà","bánh","pizza","lẩu","nướng","quán","nhậu","highlands","starbucks","ăn trưa","ăn sáng","ăn tối","đồ ăn","grabfood","shopeefood","nhà hàng"],
  travel:      ["grab","taxi","xăng","xe buýt","xe bus","bus","gojek","xe ôm","gửi xe","đi lại","vé xe","vé tàu","vé máy bay"],
  clothes:     ["quần","áo","giày","dép","thời trang","h&m","zara","uniqlo","túi xách"],
  health:      ["thuốc","bác sĩ","khám","bệnh viện","y tế","nhà thuốc","bệnh","phòng khám","răng","vitamin"],
  education:   ["học","sách","khóa học","khoá học","học phí","trường","udemy","coursera","lớp"],
  electricity: ["tiền điện","điện","nước","gas","internet","wifi","điện nước","tiền nước"],
  cosmetics:   ["mỹ phẩm","kem","son","son môi","nước hoa","mac","innisfree","skincare","serum"],
  social:      ["tiệc","giao lưu","sinh nhật","party","bạn bè","cưới","đám cưới","mừng"],
  phone:       ["điện thoại","viettel","vinaphone","mobifone","nạp tiền","nạp thẻ","sim","4g"],
  rent:        ["tiền nhà","phòng trọ","thuê nhà","thuê","chung cư","tiền phòng"],
};
const INCOME_KW = {
  salary:   ["lương","tiền lương","salary"],
  bonus:    ["thưởng","bonus","tết","hoa hồng"],
  invest:   ["đầu tư","lãi","cổ tức","cổ phiếu","crypto","chứng khoán"],
  other_in: ["bán","hoàn tiền","biếu","mừng tuổi"],
};
function autoCateg(note, type) {
  const text = " " + norm(note) + " ";
  const table = type === "income" ? INCOME_KW : EXPENSE_KW;
  let best = null, bestLen = 0;
  for (const [cat, words] of Object.entries(table)) {
    for (const w of words) {
      const k = norm(w);
      if (k.length > bestLen && text.includes(" " + k + " ")) { best = cat; bestLen = k.length; }
    }
  }
  return best;
}

// ─── DỮ LIỆU ĐÁM MÂY ─────────────────────────────────────────────────────────
// Supabase chỉ trả tối đa 1000 dòng/lần → tải theo từng trang để không bị mất dữ liệu
async function fetchAll(table, orderCols) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select("*");
    orderCols.forEach((c) => { q = q.order(c, { ascending: false }); });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}
const fromTxn = (r) => ({ id: r.id, date: r.date, amount: Number(r.amount), type: r.type, category: r.category, note: r.note || "" });
const fromBudget = (r) => ({ category: r.category, limit: Number(r.limit_amount) });
const fromDebt = (r) => ({ id: r.id, name: r.name, amount: Number(r.amount), remaining: Number(r.remaining), dueDate: r.due_date || "", type: r.type, note: r.note || "" });

// ─── STYLE ───────────────────────────────────────────────────────────────────
const css = {
  wrap:    { fontFamily: "'Segoe UI',system-ui,sans-serif", maxWidth: 480, margin: "0 auto", minHeight: "100dvh", background: "#F1F5F9", display: "flex", flexDirection: "column", position: "relative" },
  hdr:     { background: `linear-gradient(145deg,${P} 0%,${PD} 100%)`, color: "#fff", padding: "20px 20px 24px", borderRadius: "0 0 28px 28px", boxShadow: "0 4px 20px rgba(249,115,22,.35)" },
  card:    { background: "#fff", borderRadius: 20, padding: 16, marginBottom: 12, boxShadow: "0 2px 8px rgba(0,0,0,.06)" },
  btn:     (c = P, t = "#fff") => ({ background: c, color: t, border: "none", borderRadius: 14, padding: "14px 20px", fontSize: 15, fontWeight: 700, cursor: "pointer", width: "100%", fontFamily: "inherit" }),
  inp:     { width: "100%", border: "1.5px solid #E2E8F0", borderRadius: 14, padding: "12px 14px", fontSize: 16, outline: "none", boxSizing: "border-box", background: "#FAFAFA", fontFamily: "inherit" },
  tabBtn:  (a) => ({ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "10px 2px 8px", cursor: "pointer", borderTop: `3px solid ${a ? P : "transparent"}`, color: a ? P : "#94A3B8", fontSize: 10, fontWeight: a ? 700 : 400, gap: 3, transition: "all .2s", background: "#fff" }),
  typeBtn: (a) => ({ flex: 1, padding: "10px 8px", borderRadius: 12, border: "none", fontWeight: 700, fontSize: 14, cursor: "pointer", background: a ? P : "#F1F5F9", color: a ? "#fff" : "#64748B", transition: "all .2s", fontFamily: "inherit" }),
  catBtn:  (a) => ({ display: "flex", flexDirection: "column", alignItems: "center", padding: "8px 6px", borderRadius: 14, border: `2.5px solid ${a ? P : "transparent"}`, background: a ? PL : "#F8FAFC", cursor: "pointer", width: 66, gap: 3, transition: "all .2s", fontFamily: "inherit" }),
  navBtn:  { background: "rgba(255,255,255,.2)", border: "none", color: "#fff", borderRadius: 10, padding: "8px 14px", cursor: "pointer", fontSize: 18, fontWeight: 700 },
  label:   { fontSize: 12, color: "#94A3B8", fontWeight: 600, letterSpacing: .5, display: "block", marginBottom: 5 },
  overlay: { position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", display: "flex", alignItems: "flex-end", zIndex: 200, backdropFilter: "blur(4px)" },
  sheet:   { background: "#fff", borderRadius: "28px 28px 0 0", padding: 24, width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,.2)" },
  chip:    { fontSize: 11, padding: "3px 10px", borderRadius: 10, border: `1px solid ${P}`, background: PL, color: PD, cursor: "pointer", fontFamily: "inherit" },
  chipOff: { fontSize: 11, padding: "3px 10px", borderRadius: 10, border: "1px solid #E2E8F0", background: "#fff", color: "#94A3B8", cursor: "pointer", fontFamily: "inherit" },
};

const TABS = [
  { id: "input",  icon: "✏️", label: "Nhập vào" },
  { id: "list",   icon: "📅", label: "Lịch" },
  { id: "report", icon: "📊", label: "Báo cáo" },
  { id: "budget", icon: "💼", label: "Ngân sách" },
  { id: "more",   icon: "🤖", label: "AI & Nợ" },
];

function Splash({ icon = "💰", text, children }) {
  return (
    <div style={{ ...css.wrap, alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
      <p style={{ fontSize: 44, margin: 0 }}>{icon}</p>
      <p style={{ color: "#64748B", fontSize: 14, maxWidth: 320, lineHeight: 1.6 }}>{text}</p>
      {children}
    </div>
  );
}
const Stat = ({ label, color, value }) => (
  <div style={{ background: "rgba(255,255,255,.15)", borderRadius: 12, padding: "8px 12px", flex: 1 }}>
    <p style={{ margin: 0, fontSize: 11, opacity: .8 }}>{label}</p>
    <p style={{ margin: "2px 0 0", fontWeight: 700, fontSize: 15, color }}>{value}</p>
  </div>
);
const MonthNav = ({ onPrev, onNext, children }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
    <button onClick={onPrev} style={css.navBtn} aria-label="Tháng trước">‹</button>
    <div style={{ textAlign: "center" }}>{children}</div>
    <button onClick={onNext} style={css.navBtn} aria-label="Tháng sau">›</button>
  </div>
);

// ─── GỐC: QUẢN LÝ ĐĂNG NHẬP ──────────────────────────────────────────────────
export default function Root() {
  const [session, setSession] = useState(undefined); // undefined = đang kiểm tra
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session)).catch(() => setSession(null));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabase) {
    return <Splash icon="🔧" text="Chưa cấu hình Supabase. Hãy thêm biến môi trường VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY rồi Redeploy." />;
  }
  if (session === undefined) return <Splash text="Đang tải…" />;
  if (!session) return <AuthScreen />;
  if (recovery) return <ResetPasswordScreen onDone={() => setRecovery(false)} />;
  // key theo user: đổi tài khoản là toàn bộ dữ liệu cũ trong bộ nhớ bị hủy, không rò rỉ sang người sau
  return <Tracker key={session.user.id} session={session} />;
}

// ─── ỨNG DỤNG CHÍNH ──────────────────────────────────────────────────────────
function Tracker({ session }) {
  const userId = session.user.id;
  const email = session.user.email;

  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [pending, setPending] = useState(0);      // số thao tác đang lưu lên mạng
  const [tab, setTab] = useState("input");
  const [transactions, setTxn] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [debts, setDebts] = useState([]);
  const [month, setMonth] = useState(toMonth());

  const [iType, setIType] = useState("expense");
  const [iAmt, setIAmt] = useState("");
  const [iCat, setICat] = useState("food");
  const [catManual, setCatManual] = useState(false);
  const [iNote, setINote] = useState("");
  const [iDate, setIDate] = useState(toDay());
  const [toast, setToast] = useState(null);
  const [catHint, setCatHint] = useState(false);
  const toastT = useRef(null);
  const hintT = useRef(null);

  const [aiMsgs, setAiMsgs] = useState([GREETING]);
  const [aiIn, setAiIn] = useState("");
  const [aiLoad, setAiLoad] = useState(false);
  const chatRef = useRef(null);

  const [bModal, setBModal] = useState(false);
  const [bCat, setBCat] = useState("food");
  const [bAmt, setBAmt] = useState("");
  const [dModal, setDModal] = useState(false);
  const [dForm, setDForm] = useState(EMPTY_DEBT);
  const [payId, setPayId] = useState(null);
  const [payAmt, setPayAmt] = useState("");
  const [dlg, setDlg] = useState(null);

  const showToast = useCallback((msg, type = "success") => {
    clearTimeout(toastT.current);
    setToast({ msg, type });
    toastT.current = setTimeout(() => setToast(null), 2500);
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const [t, b, d] = await Promise.all([
        fetchAll("transactions", ["date", "created_at", "id"]),
        fetchAll("budgets", ["category"]),
        fetchAll("debts", ["created_at", "id"]),
      ]);
      setTxn(t.map(fromTxn)); setBudgets(b.map(fromBudget)); setDebts(d.map(fromDebt));
      setStatus("ready");
      if (silent) showToast("🔄 Đã tải lại dữ liệu");
    } catch (e) {
      console.error(e);
      if (silent) showToast("❌ Không tải được dữ liệu", "error");
      else setStatus("error");
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  // Cảnh báo nếu đóng trang khi còn dữ liệu chưa kịp lưu
  useEffect(() => {
    if (!pending) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [pending]);

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [aiMsgs, aiLoad]);
  useEffect(() => () => { clearTimeout(toastT.current); clearTimeout(hintT.current); }, []);

  // Chạy 1 thao tác lưu lên mạng; lỗi thì hoàn tác giao diện + báo cho người dùng
  const run = async (fn, rollback) => {
    setPending((p) => p + 1);
    try {
      const { error } = await fn();
      if (error) throw error;
      return true;
    } catch (e) {
      console.error(e);
      if (rollback) rollback();
      showToast("❌ Lưu thất bại, hãy kiểm tra mạng và thử lại", "error");
      return false;
    } finally {
      setPending((p) => p - 1);
    }
  };

  // ── Số liệu ──
  const monthTxn = useMemo(() => transactions.filter((t) => t.date.startsWith(month)), [transactions, month]);
  const totalInc = useMemo(() => monthTxn.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0), [monthTxn]);
  const totalExp = useMemo(() => monthTxn.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0), [monthTxn]);
  const balance = useMemo(() => transactions.reduce((s, t) => (t.type === "income" ? s + t.amount : s - t.amount), 0), [transactions]);

  const catData = useMemo(() => {
    const m = {};
    monthTxn.filter((t) => t.type === "expense").forEach((t) => { m[t.category] = (m[t.category] || 0) + t.amount; });
    return Object.entries(m).map(([id, value]) => {
      const c = getCat(id);
      return { id, name: c.name, value, color: c.color, icon: c.icon, pct: totalExp ? Math.round((value / totalExp) * 100) : 0 };
    }).sort((a, b) => b.value - a.value);
  }, [monthTxn, totalExp]);

  const budgetData = useMemo(() => budgets.map((b) => {
    const spent = monthTxn.filter((t) => t.type === "expense" && t.category === b.category).reduce((s, t) => s + t.amount, 0);
    const rawPct = b.limit ? Math.round((spent / b.limit) * 100) : 0;
    return { ...b, spent, cat: getCat(b.category), rawPct, pct: Math.min(100, rawPct), over: spent > b.limit };
  }), [budgets, monthTxn]);

  const alerts = useMemo(() => {
    const a = [];
    if (month === toMonth()) {
      budgetData.forEach((b) => {
        if (b.over) a.push(`🚨 ${b.cat.icon} ${b.cat.name}: vượt ngân sách`);
        else if (b.rawPct >= 90) a.push(`⚠️ ${b.cat.icon} ${b.cat.name}: ${b.rawPct}% ngân sách`);
      });
    }
    debts.forEach((d) => {
      if (d.remaining <= 0) return;
      const diff = daysUntil(d.dueDate);
      if (diff === null) return;
      if (d.type === "owed") {
        if (diff < 0) a.push(`🚨 Nợ ${d.name} quá hạn ${-diff} ngày`);
        else if (diff <= 7) a.push(`🔔 Trả ${d.name}: ${fmtS(d.remaining)} (${diff === 0 ? "hôm nay" : diff + " ngày"})`);
      } else if (diff < 0) a.push(`🔔 ${d.name} nợ bạn quá hạn ${-diff} ngày`);
    });
    return a;
  }, [budgetData, debts, month]);

  const grouped = useMemo(() => {
    const g = {};
    monthTxn.forEach((t) => { (g[t.date] = g[t.date] || []).push(t); });
    return Object.entries(g).sort((a, b) => b[0].localeCompare(a[0]));
  }, [monthTxn]);

  const trendData = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const m = shiftMonth(month, i - 5);
    const tx = transactions.filter((t) => t.date.startsWith(m));
    return {
      name: m.slice(5) + "/" + m.slice(2, 4),
      income: tx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0) / 1000000,
      expense: tx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0) / 1000000,
    };
  }), [transactions, month]);

  const payDebt = debts.find((x) => x.id === payId);

  // ── Thao tác ──
  const switchType = (t) => {
    setIType(t); setCatManual(false);
    setICat(autoCateg(iNote, t) || (t === "expense" ? "food" : "salary"));
  };

  const handleNote = (val) => {
    setINote(val);
    if (catManual) return;
    const s = autoCateg(val, iType);
    if (s) {
      setICat(s); setCatHint(true);
      clearTimeout(hintT.current);
      hintT.current = setTimeout(() => setCatHint(false), 2000);
    }
  };

  const handleAdd = () => {
    const amt = parseAmt(iAmt);
    if (!amt) return showToast("Vui lòng nhập số tiền", "error");
    if (!iDate || iDate < "2000-01-01" || iDate > "2100-12-31") return showToast("Ngày không hợp lệ", "error");
    const row = { id: uid(), date: iDate, amount: amt, type: iType, category: iCat, note: iNote.trim() || getCat(iCat).name };
    setTxn((p) => [row, ...p]);
    setMonth(iDate.slice(0, 7));
    setIAmt(""); setINote(""); setCatManual(false);
    showToast("✅ Đã ghi thành công!");
    run(() => supabase.from("transactions").insert({ ...row, user_id: userId }),
        () => setTxn((p) => p.filter((x) => x.id !== row.id)));
  };

  const deleteTxn = (t) => {
    setTxn((p) => p.filter((x) => x.id !== t.id));
    showToast("🗑️ Đã xóa giao dịch");
    run(() => supabase.from("transactions").delete().eq("id", t.id),
        () => setTxn((p) => [t, ...p]));
  };

  const openBudget = (catId) => {
    const ex = budgets.find((b) => b.category === catId);
    setBCat(catId); setBAmt(ex ? fmtInput(ex.limit) : ""); setBModal(true);
  };

  const saveBudget = () => {
    const amt = parseAmt(bAmt);
    if (!amt) return showToast("Nhập giới hạn hợp lệ", "error");
    const snap = budgets;
    setBudgets(snap.find((b) => b.category === bCat)
      ? snap.map((b) => (b.category === bCat ? { ...b, limit: amt } : b))
      : [...snap, { category: bCat, limit: amt }]);
    setBModal(false); setBAmt("");
    showToast("💼 Đã cập nhật ngân sách");
    run(() => supabase.from("budgets").upsert({ user_id: userId, category: bCat, limit_amount: amt }, { onConflict: "user_id,category" }),
        () => setBudgets(snap));
  };

  const deleteBudget = (category) => {
    const snap = budgets;
    setBudgets(snap.filter((x) => x.category !== category));
    showToast("🗑️ Đã xóa ngân sách");
    run(() => supabase.from("budgets").delete().eq("user_id", userId).eq("category", category),
        () => setBudgets(snap));
  };

  const saveDebt = () => {
    const amt = parseAmt(dForm.amount);
    const name = dForm.name.trim();
    if (!amt || !name) return showToast("Điền tên và số tiền", "error");
    const row = { id: uid(), name, amount: amt, remaining: amt, dueDate: dForm.dueDate, type: dForm.type, note: dForm.note.trim() };
    setDebts((p) => [...p, row]);
    setDModal(false); setDForm(EMPTY_DEBT);
    showToast("💸 Đã thêm khoản nợ");
    run(() => supabase.from("debts").insert({
      id: row.id, user_id: userId, name: row.name, amount: row.amount, remaining: row.remaining,
      due_date: row.dueDate || null, type: row.type, note: row.note,
    }), () => setDebts((p) => p.filter((x) => x.id !== row.id)));
  };

  const savePay = () => {
    if (!payDebt) return;
    const amt = Math.min(parseAmt(payAmt), payDebt.remaining);
    if (!amt) return showToast("Nhập số tiền hợp lệ", "error");
    const snap = debts;
    const remaining = payDebt.remaining - amt;
    setDebts(snap.map((x) => (x.id === payDebt.id ? { ...x, remaining } : x)));
    const id = payDebt.id;
    setPayId(null); setPayAmt("");
    showToast("✅ Đã cập nhật thanh toán");
    run(() => supabase.from("debts").update({ remaining }).eq("id", id), () => setDebts(snap));
  };

  const deleteDebt = (d) => {
    const snap = debts;
    setDebts(snap.filter((x) => x.id !== d.id));
    showToast("🗑️ Đã xóa khoản nợ");
    run(() => supabase.from("debts").delete().eq("id", d.id), () => setDebts(snap));
  };

  const clearAll = async () => {
    const ok = await run(async () => {
      const rs = await Promise.all(["transactions", "budgets", "debts"].map((t) => supabase.from(t).delete().eq("user_id", userId)));
      return { error: rs.find((r) => r.error)?.error || null };
    });
    if (ok) { setTxn([]); setBudgets([]); setDebts([]); showToast("🗑️ Đã xóa toàn bộ dữ liệu"); }
  };

  const summarize = (m) => {
    const tx = transactions.filter((t) => t.date.startsWith(m));
    const inc = tx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
    const exp = tx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
    const cats = {};
    tx.filter((t) => t.type === "expense").forEach((t) => { cats[t.category] = (cats[t.category] || 0) + t.amount; });
    const list = Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([id, v]) => `${getCat(id).name} ${fmtS(v)}`).join(", ");
    return `Thu=${fmt(inc)}, Chi=${fmt(exp)}${list ? `, chi theo mục: ${list}` : ""}`;
  };

  const handleAIChat = async () => {
    if (!aiIn.trim() || aiLoad) return;
    const userMsg = { role: "user", content: aiIn.trim().slice(0, 500) };
    setAiIn("");
    setAiMsgs((p) => [...p, userMsg]);
    setAiLoad(true);

    const ctx = `Tháng đang xem ${month}: ${summarize(month)}. Tháng trước (${shiftMonth(month, -1)}): ${summarize(shiftMonth(month, -1))}. Số dư tích lũy=${fmt(balance)}. Ngân sách: ${budgetData.map((b) => `${b.cat.name} ${fmtS(b.spent)}/${fmtS(b.limit)}`).join(", ") || "chưa đặt"}. Vay nợ: ${debts.map((d) => `${d.name} còn ${fmtS(d.remaining)} ${d.type === "owed" ? "(phải trả)" : "(được đòi)"}`).join(", ") || "không có"}. Giao dịch gần nhất: ${transactions.slice(0, 6).map((t) => `${t.date} ${t.type === "expense" ? "-" : "+"}${fmtS(t.amount)} ${t.note}`).join("; ")}.`;
    const history = [...aiMsgs.slice(1).filter((m) => !m.err).map(({ role, content }) => ({ role, content })), userMsg].slice(-10);

    try {
      const { data: s } = await supabase.auth.getSession();
      const token = s.session && s.session.access_token;
      if (!token) throw Object.assign(new Error("no session"), { status: 401 });
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30000);
      let res;
      try {
        res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ context: ctx, messages: history }),
          signal: ctl.signal,
        });
      } finally { clearTimeout(timer); }
      if (!res.ok) throw Object.assign(new Error("http"), { status: res.status });
      const data = await res.json();
      setAiMsgs((p) => [...p, { role: "assistant", content: data.text || "Xin lỗi, thử lại nhé!" }]);
    } catch (e) {
      const m = e.status === 401 ? "🔒 Phiên đăng nhập đã hết hạn, hãy đăng nhập lại."
        : e.status === 429 ? "⏳ Bạn đã hỏi khá nhiều, thử lại sau ít phút nhé!"
        : "❌ Không kết nối được trợ lý AI. Thử lại sau nhé!";
      setAiMsgs((p) => [...p, { role: "assistant", content: m, err: true }]);
    }
    setAiLoad(false);
  };

  const askConfirm = (cfg) => setDlg(cfg);
  const prevMonth = () => setMonth((m) => shiftMonth(m, -1));
  const nextMonth = () => setMonth((m) => shiftMonth(m, 1));

  // ── Màn hình chờ / lỗi tải ──
  if (status === "loading") return <Splash text="Đang tải dữ liệu của bạn…" />;
  if (status === "error") {
    return (
      <Splash icon="⚠️" text="Không tải được dữ liệu. Hãy kiểm tra kết nối mạng rồi thử lại.">
        <div style={{ display: "flex", gap: 10 }}>
          <button style={{ ...css.btn(), width: "auto" }} onClick={() => load()}>Thử lại</button>
          <button style={{ ...css.btn("#F1F5F9", "#475569"), width: "auto" }} onClick={() => supabase.auth.signOut({ scope: "local" })}>Đăng xuất</button>
        </div>
      </Splash>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div style={css.wrap}>

      {toast && (
        <div style={{
          position: "fixed", top: 16, left: "50%", transform: "translateX(-50%)", zIndex: 999,
          background: toast.type === "error" ? "#FEE2E2" : "#D1FAE5",
          color: toast.type === "error" ? "#991B1B" : "#065F46",
          borderRadius: 14, padding: "10px 20px", fontWeight: 600, fontSize: 13,
          boxShadow: "0 4px 20px rgba(0,0,0,.15)", maxWidth: "92vw", textAlign: "center",
          animation: "slideDown .3s ease",
        }}>{toast.msg}</div>
      )}

      {alerts.length > 0 && (
        <div style={{ background: "#FEF3C7", padding: "8px 16px", fontSize: 12, color: "#92400E", display: "flex", gap: 16, overflowX: "auto" }}>
          {alerts.map((a, i) => <span key={i} style={{ whiteSpace: "nowrap" }}>{a}</span>)}
        </div>
      )}

      {/* ══ NHẬP VÀO ══ */}
      {tab === "input" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={css.hdr}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <p style={{ margin: 0, fontSize: 12, opacity: .8, letterSpacing: 1, textTransform: "uppercase" }}>Số dư tích lũy</p>
              <span style={{ fontSize: 11, background: "rgba(255,255,255,.2)", padding: "3px 10px", borderRadius: 20 }}>
                {pending ? "⏳ Đang lưu…" : "☁️ Đã đồng bộ"}
              </span>
            </div>
            <h1 style={{ margin: "4px 0 0", fontSize: 30, fontWeight: 800, letterSpacing: -1 }}>{fmt(balance)}</h1>
            <p style={{ margin: "12px 0 6px", fontSize: 12, opacity: .85 }}>📅 {monthLabel(month)}</p>
            <div style={{ display: "flex", gap: 10 }}>
              <Stat label="↑ Thu" color="#A7F3D0" value={fmtS(totalInc)} />
              <Stat label="↓ Chi" color="#FCA5A5" value={fmtS(totalExp)} />
              <Stat label="= Còn lại" color={totalInc - totalExp >= 0 ? "#A7F3D0" : "#FCA5A5"} value={fmtS(totalInc - totalExp)} />
            </div>
          </div>

          <div style={{ padding: 16 }}>
            <div style={css.card}>
              <div style={{ display: "flex", gap: 6, marginBottom: 16, background: "#F1F5F9", borderRadius: 14, padding: 4 }}>
                <button style={css.typeBtn(iType === "expense")} onClick={() => switchType("expense")}>🔴 Chi tiêu</button>
                <button style={css.typeBtn(iType === "income")} onClick={() => switchType("income")}>🟢 Thu nhập</button>
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={css.label}>SỐ TIỀN</label>
                <input
                  style={{ ...css.inp, fontSize: 26, fontWeight: 800, color: iType === "expense" ? "#EF4444" : "#10B981", textAlign: "right", letterSpacing: -1 }}
                  placeholder="0đ" value={iAmt} inputMode="numeric"
                  onChange={(e) => setIAmt(fmtInput(e.target.value))}
                />
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={css.label}>NGÀY</label>
                <input type="date" style={css.inp} value={iDate} min="2000-01-01" max="2100-12-31" onChange={(e) => setIDate(e.target.value)} />
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={css.label}>
                  GHI CHÚ &nbsp;
                  <span style={{ color: P, fontWeight: 500, fontSize: 11, textTransform: "none", letterSpacing: 0 }}>✨ AI tự phân loại</span>
                </label>
                <input
                  style={css.inp} maxLength={200}
                  placeholder='VD: "Ăn phở bò", "Grab đi làm", "Lương tháng 5"…'
                  value={iNote} onChange={(e) => handleNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                />
                {catHint && <p style={{ margin: "4px 0 0", fontSize: 11, color: P, fontWeight: 500 }}>✨ AI nhận diện: {getCat(iCat).icon} {getCat(iCat).name}</p>}
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ ...css.label, marginBottom: 8 }}>{iType === "expense" ? "DANH MỤC" : "LOẠI THU NHẬP"}</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                  {(iType === "expense" ? EXPENSE_CATS : INCOME_CATS).map((c) => (
                    <button key={c.id} style={css.catBtn(iCat === c.id)} onClick={() => { setICat(c.id); setCatManual(true); }}>
                      <span style={{ fontSize: 22 }}>{c.icon}</span>
                      <span style={{ fontSize: 9, color: iCat === c.id ? PD : "#64748B", textAlign: "center", lineHeight: 1.2 }}>{c.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button style={css.btn()} onClick={handleAdd}>{iType === "expense" ? "📝 Ghi chi tiêu" : "💰 Ghi thu nhập"}</button>
            </div>

            {transactions.length > 0 && (
              <div style={css.card}>
                <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 700, color: "#475569" }}>Giao dịch gần nhất</p>
                {transactions.slice(0, 3).map((t) => {
                  const c = getCat(t.category);
                  return (
                    <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #F1F5F9" }}>
                      <span style={{ fontSize: 20 }}>{c.icon}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note}</p>
                        <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>{t.date}</p>
                      </div>
                      <span style={{ fontSize: 13, fontWeight: 700, color: t.type === "expense" ? "#EF4444" : "#10B981" }}>
                        {t.type === "expense" ? "-" : "+"}{fmtS(t.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══ LỊCH ══ */}
      {tab === "list" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={css.hdr}>
            <MonthNav onPrev={prevMonth} onNext={nextMonth}>
              <p style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{monthLabel(month)}</p>
              <p style={{ margin: "2px 0 0", fontSize: 12, opacity: .85 }}>Thu: {fmtS(totalInc)} · Chi: {fmtS(totalExp)} · Còn: {fmtS(totalInc - totalExp)}</p>
            </MonthNav>
          </div>

          <div style={{ padding: "12px 16px" }}>
            {grouped.length === 0 ? (
              <div style={{ textAlign: "center", padding: "60px 20px", color: "#94A3B8" }}>
                <p style={{ fontSize: 50, margin: 0 }}>📭</p>
                <p style={{ fontSize: 15, marginTop: 8 }}>Chưa có giao dịch tháng này</p>
                <button style={{ ...css.btn(P), width: "auto", padding: "10px 24px", marginTop: 8 }} onClick={() => setTab("input")}>+ Thêm giao dịch</button>
              </div>
            ) : grouped.map(([date, txns]) => {
              const dayTotal = txns.reduce((s, t) => (t.type === "expense" ? s - t.amount : s + t.amount), 0);
              const d = new Date(date + "T00:00:00");
              return (
                <div key={date} style={css.card}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, paddingBottom: 8, borderBottom: "1px solid #F1F5F9" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ background: P, color: "#fff", borderRadius: 10, width: 36, height: 36, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <span style={{ fontSize: 14, fontWeight: 800, lineHeight: 1 }}>{date.slice(8)}</span>
                        <span style={{ fontSize: 8, opacity: .85 }}>{DAYS[d.getDay()]}</span>
                      </div>
                      <span style={{ fontSize: 12, color: "#64748B" }}>{date.slice(5, 7)}/{date.slice(0, 4)}</span>
                    </div>
                    <span style={{ fontSize: 14, fontWeight: 700, color: dayTotal >= 0 ? "#10B981" : "#EF4444" }}>{dayTotal > 0 ? "+" : ""}{fmtS(dayTotal)}</span>
                  </div>
                  {txns.map((t) => {
                    const c = getCat(t.category);
                    return (
                      <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderBottom: "1px solid #F8FAFC" }}>
                        <div style={{ width: 38, height: 38, borderRadius: 12, background: c.color + "20", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <span style={{ fontSize: 20 }}>{c.icon}</span>
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ margin: 0, fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note}</p>
                          <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>{c.name}</p>
                        </div>
                        <span style={{ fontSize: 14, fontWeight: 700, color: t.type === "expense" ? "#EF4444" : "#10B981", flexShrink: 0 }}>
                          {t.type === "expense" ? "-" : "+"}{fmt(t.amount)}
                        </span>
                        <button
                          aria-label="Xóa giao dịch"
                          onClick={() => askConfirm({ icon: "🗑️", title: "Xóa giao dịch này?", text: `${t.note} · ${fmt(t.amount)}`, okLabel: "Xóa", action: () => deleteTxn(t) })}
                          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 14, color: "#CBD5E1", padding: 4, flexShrink: 0 }}
                        >🗑</button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ══ BÁO CÁO ══ */}
      {tab === "report" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={css.hdr}>
            <div style={{ marginBottom: 14 }}>
              <MonthNav onPrev={prevMonth} onNext={nextMonth}>
                <p style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>📊 {monthLabel(month)}</p>
              </MonthNav>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <Stat label="Thu nhập" color="#A7F3D0" value={fmtS(totalInc)} />
              <Stat label="Chi tiêu" color="#FCA5A5" value={fmtS(totalExp)} />
              <Stat label="Tiết kiệm" color={totalInc - totalExp >= 0 ? "#A7F3D0" : "#FCA5A5"} value={fmtS(totalInc - totalExp)} />
            </div>
          </div>

          <div style={{ padding: "12px 16px" }}>
            {catData.length > 0 ? (
              <div style={css.card}>
                <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 700 }}>Chi tiêu theo danh mục</h3>
                <p style={{ margin: "0 0 12px", fontSize: 12, color: "#94A3B8" }}>Tổng: {fmt(totalExp)}</p>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={catData} cx="50%" cy="50%" innerRadius={55} outerRadius={85} dataKey="value" nameKey="name" paddingAngle={3} startAngle={90} endAngle={-270}>
                      {catData.map((c, i) => <Cell key={i} fill={c.color} />)}
                    </Pie>
                    <Tooltip formatter={(v, n) => [fmt(v), n]} />
                  </PieChart>
                </ResponsiveContainer>
                <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 8 }}>
                  {catData.map((c) => (
                    <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ width: 10, height: 10, borderRadius: "50%", background: c.color, flexShrink: 0 }} />
                      <span style={{ flex: 1, fontSize: 13, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.icon} {c.name}</span>
                      <div style={{ width: 60, height: 5, borderRadius: 3, background: "#F1F5F9", overflow: "hidden", flexShrink: 0 }}>
                        <div style={{ height: "100%", width: `${c.pct}%`, background: c.color, borderRadius: 3 }} />
                      </div>
                      <span style={{ fontSize: 12, color: "#64748B", width: 32, textAlign: "right", flexShrink: 0 }}>{c.pct}%</span>
                      <span style={{ fontSize: 13, fontWeight: 700, width: 56, textAlign: "right", flexShrink: 0 }}>{fmtS(c.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ ...css.card, textAlign: "center", color: "#94A3B8", padding: 32 }}>
                <p style={{ fontSize: 40, margin: 0 }}>📊</p><p>Chưa có dữ liệu chi tiêu</p>
              </div>
            )}

            <div style={css.card}>
              <h3 style={{ margin: "0 0 14px", fontSize: 14, fontWeight: 700 }}>Xu hướng 6 tháng (triệu đ)</h3>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={trendData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gi" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={.3} /><stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="ge" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={P} stopOpacity={.3} /><stop offset="95%" stopColor={P} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v) => v.toFixed(1) + "tr"} />
                  <Area type="monotone" dataKey="income" stroke="#10B981" fill="url(#gi)" strokeWidth={2} name="Thu nhập" dot={false} />
                  <Area type="monotone" dataKey="expense" stroke={P} fill="url(#ge)" strokeWidth={2} name="Chi tiêu" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
              <div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 8 }}>
                <span style={{ fontSize: 12, color: "#10B981" }}>■ Thu nhập</span>
                <span style={{ fontSize: 12, color: P }}>■ Chi tiêu</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ NGÂN SÁCH ══ */}
      {tab === "budget" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={css.hdr}>
            <MonthNav onPrev={prevMonth} onNext={nextMonth}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>💼 Ngân sách</h2>
              <p style={{ margin: "2px 0 0", opacity: .85, fontSize: 12 }}>{monthLabel(month)}</p>
            </MonthNav>
            <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
              <Stat label="Tổng ngân sách" color="#fff" value={fmtS(budgets.reduce((s, b) => s + b.limit, 0))} />
              <Stat label="Đã chi (có NS)" color="#FCA5A5" value={fmtS(budgetData.reduce((s, b) => s + b.spent, 0))} />
            </div>
          </div>

          <div style={{ padding: "12px 16px" }}>
            {budgetData.length === 0 && (
              <div style={{ ...css.card, textAlign: "center", color: "#94A3B8", padding: 28 }}>
                <p style={{ fontSize: 40, margin: 0 }}>💼</p><p style={{ margin: "6px 0 0" }}>Chưa đặt ngân sách nào</p>
              </div>
            )}

            {budgetData.map((b) => {
              const color = b.over ? "#EF4444" : b.rawPct > 70 ? "#F59E0B" : "#10B981";
              return (
                <div key={b.category} style={{ ...css.card, borderLeft: `4px solid ${color}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 14, background: b.cat.color + "20", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <span style={{ fontSize: 24 }}>{b.cat.icon}</span>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>{b.cat.name}</p>
                      <p style={{ margin: 0, fontSize: 12, color: b.over ? "#EF4444" : "#64748B" }}>{fmt(b.spent)} / {fmt(b.limit)}</p>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <p style={{ margin: 0, fontSize: 20, fontWeight: 800, color }}>{b.rawPct}%</p>
                      <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>sử dụng</p>
                    </div>
                  </div>
                  <div style={{ height: 10, borderRadius: 6, background: "#F1F5F9", overflow: "hidden", marginBottom: 4 }}>
                    <div style={{ height: "100%", width: `${b.pct}%`, borderRadius: 6, background: color, transition: "width .6s ease" }} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
                    {b.over
                      ? <p style={{ margin: 0, fontSize: 11, color: "#EF4444", fontWeight: 600 }}>⚠️ Vượt ngân sách {fmt(b.spent - b.limit)}!</p>
                      : <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>Còn lại: {fmt(b.limit - b.spent)}</p>}
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => openBudget(b.category)} style={css.chip}>Sửa</button>
                      <button
                        onClick={() => askConfirm({ icon: "🗑️", title: "Xóa ngân sách?", text: `${b.cat.icon} ${b.cat.name}`, okLabel: "Xóa", action: () => deleteBudget(b.category) })}
                        style={css.chipOff}
                      >Xóa</button>
                    </div>
                  </div>
                </div>
              );
            })}

            <button style={css.btn()} onClick={() => openBudget(bCat)}>+ Thêm / sửa ngân sách</button>

            {catData.filter((c) => !budgets.find((b) => b.category === c.id)).length > 0 && (
              <div style={{ ...css.card, marginTop: 12 }}>
                <p style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#475569" }}>Danh mục chưa có ngân sách</p>
                {catData.filter((c) => !budgets.find((b) => b.category === c.id)).map((c) => (
                  <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #F1F5F9" }}>
                    <span style={{ fontSize: 20 }}>{c.icon}</span>
                    <span style={{ flex: 1, fontSize: 13 }}>{c.name}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "#EF4444" }}>{fmt(c.value)}</span>
                    <button onClick={() => openBudget(c.id)} style={{ ...css.chip, borderRadius: 20, border: "none" }}>+ NS</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══ AI & NỢ ══ */}
      {tab === "more" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={css.hdr}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>🤖 AI Tài chính & Vay nợ</h2>
            <p style={{ margin: "4px 0 0", opacity: .8, fontSize: 13 }}>Trợ lý thông minh powered by Claude</p>
          </div>

          <div style={{ padding: "12px 16px" }}>
            {/* Chat AI */}
            <div style={css.card}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 12, background: `linear-gradient(135deg,${P},${PD})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>🤖</div>
                <div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>Trợ lý AI Tài chính</p>
                  <p style={{ margin: 0, fontSize: 11, color: "#10B981", fontWeight: 600 }}>● Claude AI</p>
                </div>
              </div>

              <div ref={chatRef} style={{ height: 300, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, marginBottom: 12, padding: "4px 0" }}>
                {aiMsgs.map((m, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start", gap: 8, alignItems: "flex-end" }}>
                    {m.role === "assistant" && <div style={{ width: 28, height: 28, borderRadius: 10, background: `linear-gradient(135deg,${P},${PD})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, flexShrink: 0 }}>🤖</div>}
                    <div style={{
                      maxWidth: "82%", padding: "10px 14px",
                      borderRadius: m.role === "user" ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                      background: m.role === "user" ? `linear-gradient(135deg,${P},${PD})` : "#F1F5F9",
                      color: m.role === "user" ? "#fff" : "#1E293B",
                      fontSize: 13, lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word",
                    }}>{m.content}</div>
                  </div>
                ))}
                {aiLoad && (
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <div style={{ width: 28, height: 28, borderRadius: 10, background: `linear-gradient(135deg,${P},${PD})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>🤖</div>
                    <div style={{ background: "#F1F5F9", padding: "12px 16px", borderRadius: "18px 18px 18px 4px", fontSize: 13, color: "#64748B" }}>
                      <span style={{ animation: "pulse 1s infinite" }}>⏳ Đang phân tích dữ liệu…</span>
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {["Tháng này tôi chi nhiều nhất vào đâu?", "Lời khuyên tiết kiệm", "Dự báo cuối tháng", "So sánh với tháng trước"].map((q) => (
                  <button key={q} onClick={() => setAiIn(q)} style={{ fontSize: 11, padding: "4px 10px", borderRadius: 20, border: `1px solid ${PM}`, background: PL, color: PD, cursor: "pointer", fontFamily: "inherit" }}>{q}</button>
                ))}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <input
                  style={{ ...css.inp, flex: 1, borderRadius: 30, padding: "12px 16px" }} maxLength={500}
                  placeholder="Hỏi về tài chính của bạn…"
                  value={aiIn} onChange={(e) => setAiIn(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAIChat()}
                />
                <button onClick={handleAIChat} disabled={aiLoad} aria-label="Gửi" style={{
                  background: aiLoad ? "#CBD5E1" : `linear-gradient(135deg,${P},${PD})`,
                  border: "none", color: "#fff", borderRadius: 30, padding: "0 20px", cursor: aiLoad ? "default" : "pointer", fontSize: 20, flexShrink: 0,
                }}>↑</button>
              </div>
            </div>

            {/* Vay nợ */}
            <div style={css.card}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>💸 Quản lý vay nợ</h3>
                  <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>
                    Cần trả: {fmtS(debts.filter((d) => d.type === "owed").reduce((s, d) => s + d.remaining, 0))} · Cần đòi: {fmtS(debts.filter((d) => d.type === "lent").reduce((s, d) => s + d.remaining, 0))}
                  </p>
                </div>
                <button onClick={() => setDModal(true)} style={{ marginLeft: "auto", background: `linear-gradient(135deg,${P},${PD})`, border: "none", color: "#fff", borderRadius: 10, padding: "6px 14px", cursor: "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" }}>+ Thêm</button>
              </div>

              {debts.length === 0 && <p style={{ color: "#94A3B8", textAlign: "center", fontSize: 13, padding: "20px 0" }}>Không có khoản nợ nào 🎉</p>}

              {debts.map((d) => {
                const diff = daysUntil(d.dueDate);
                const paid = d.amount - d.remaining;
                const pct = d.amount ? Math.round((paid / d.amount) * 100) : 0;
                const done = d.remaining <= 0;
                const urgent = !done && diff !== null && diff <= 7;
                return (
                  <div key={d.id} style={{ padding: "12px 0", borderBottom: "1px solid #F1F5F9", opacity: done ? .6 : 1 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 8 }}>
                      <div style={{ width: 44, height: 44, borderRadius: 14, background: d.type === "owed" ? "#FEE2E2" : "#D1FAE5", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>
                        {done ? "✅" : d.type === "owed" ? "🔴" : "🟢"}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, wordBreak: "break-word" }}>{d.name}</p>
                          <div style={{ textAlign: "right", flexShrink: 0 }}>
                            <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: done ? "#94A3B8" : d.type === "owed" ? "#EF4444" : "#10B981" }}>{fmt(d.remaining)}</p>
                            <p style={{ margin: 0, fontSize: 10, color: "#94A3B8" }}>{done ? "Đã tất toán" : d.type === "owed" ? "Cần trả" : "Cần đòi"}</p>
                          </div>
                        </div>
                        {d.note && <p style={{ margin: "2px 0", fontSize: 11, color: "#64748B", wordBreak: "break-word" }}>{d.note}</p>}
                        <p style={{ margin: 0, fontSize: 11, color: urgent ? "#EF4444" : "#64748B", fontWeight: urgent ? 600 : 400 }}>
                          📅 {d.dueDate ? `Hạn ${d.dueDate}` : "Không có hạn"}
                          {!done && diff !== null && (diff < 0 ? ` · ⚠️ Quá hạn ${-diff} ngày` : diff <= 7 ? ` · ⚠️ Còn ${diff} ngày` : "")}
                        </p>
                      </div>
                    </div>
                    <div style={{ height: 7, borderRadius: 4, background: "#F1F5F9", overflow: "hidden", marginBottom: 4 }}>
                      <div style={{ height: "100%", width: `${pct}%`, borderRadius: 4, background: d.type === "owed" ? "#EF4444" : "#10B981" }} />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <p style={{ margin: 0, fontSize: 11, color: "#94A3B8" }}>Đã TT: {fmt(paid)} / {fmt(d.amount)} ({pct}%)</p>
                      <div style={{ display: "flex", gap: 6 }}>
                        {!done && <button onClick={() => { setPayId(d.id); setPayAmt(""); }} style={{ ...css.chip, fontWeight: 600 }}>{d.type === "owed" ? "Thanh toán" : "Thu hồi"}</button>}
                        <button onClick={() => askConfirm({ icon: "🗑️", title: "Xóa khoản nợ này?", text: d.name, okLabel: "Xóa", action: () => deleteDebt(d) })} style={css.chipOff}>Xóa</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tài khoản & dữ liệu */}
            <div style={css.card}>
              <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 700 }}>👤 Tài khoản</h3>
              <p style={{ margin: "0 0 12px", fontSize: 12, color: "#64748B", wordBreak: "break-all" }}>{email}</p>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <button onClick={() => load(true)} style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1, padding: "10px 12px", fontSize: 13 }}>🔄 Tải lại dữ liệu</button>
                <button onClick={() => supabase.auth.signOut({ scope: "local" })} style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1, padding: "10px 12px", fontSize: 13 }}>Đăng xuất</button>
              </div>
              <button
                onClick={() => askConfirm({ icon: "⚠️", title: "Xóa toàn bộ dữ liệu?", text: "Giao dịch, ngân sách và vay nợ của bạn sẽ bị xóa vĩnh viễn trên đám mây.", okLabel: "Xóa hết", action: clearAll })}
                style={{ ...css.btn("#FEE2E2", "#B91C1C"), padding: "10px 12px", fontSize: 13 }}
              >Xóa tất cả dữ liệu</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL NGÂN SÁCH ══ */}
      {bModal && (
        <div style={css.overlay} onClick={() => setBModal(false)}>
          <div style={css.sheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 36, height: 4, background: "#E2E8F0", borderRadius: 2, margin: "0 auto 20px" }} />
            <h3 style={{ margin: "0 0 16px", fontSize: 17, fontWeight: 800 }}>Đặt ngân sách</h3>
            <label style={css.label}>DANH MỤC</label>
            <select
              style={{ ...css.inp, marginBottom: 12 }} value={bCat}
              onChange={(e) => { const ex = budgets.find((b) => b.category === e.target.value); setBCat(e.target.value); setBAmt(ex ? fmtInput(ex.limit) : ""); }}
            >
              {EXPENSE_CATS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
            <label style={css.label}>GIỚI HẠN (đ)</label>
            <input style={{ ...css.inp, marginBottom: 20, fontSize: 20, fontWeight: 700 }} placeholder="VD: 2.000.000" value={bAmt} inputMode="numeric" onChange={(e) => setBAmt(fmtInput(e.target.value))} />
            <div style={{ display: "flex", gap: 10 }}>
              <button style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1 }} onClick={() => setBModal(false)}>Hủy</button>
              <button style={{ ...css.btn(), flex: 1 }} onClick={saveBudget}>Lưu</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL VAY NỢ ══ */}
      {dModal && (
        <div style={css.overlay} onClick={() => setDModal(false)}>
          <div style={{ ...css.sheet, maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 36, height: 4, background: "#E2E8F0", borderRadius: 2, margin: "0 auto 20px" }} />
            <h3 style={{ margin: "0 0 16px", fontSize: 17, fontWeight: 800 }}>Thêm khoản vay nợ</h3>
            <div style={{ display: "flex", gap: 8, marginBottom: 14, background: "#F1F5F9", borderRadius: 14, padding: 4 }}>
              <button style={css.typeBtn(dForm.type === "owed")} onClick={() => setDForm((f) => ({ ...f, type: "owed" }))}>🔴 Tôi nợ</button>
              <button style={css.typeBtn(dForm.type === "lent")} onClick={() => setDForm((f) => ({ ...f, type: "lent" }))}>🟢 Họ nợ tôi</button>
            </div>
            {[["Tên người / tổ chức", "name", "text", 100], ["Số tiền", "amount", "numeric", 16], ["Ngày đến hạn (không bắt buộc)", "dueDate", "date", 10], ["Ghi chú", "note", "text", 200]].map(([label, key, mode, max]) => (
              <div key={key} style={{ marginBottom: 10 }}>
                <label style={{ ...css.label, marginBottom: 4 }}>{label.toUpperCase()}</label>
                <input
                  type={mode === "date" ? "date" : "text"} style={css.inp} placeholder={label} maxLength={max}
                  min={mode === "date" ? "2000-01-01" : undefined} max={mode === "date" ? "2100-12-31" : undefined}
                  value={dForm[key]} inputMode={mode === "numeric" ? "numeric" : undefined}
                  onChange={(e) => setDForm((f) => ({ ...f, [key]: key === "amount" ? fmtInput(e.target.value) : e.target.value }))}
                />
              </div>
            ))}
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <button style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1 }} onClick={() => setDModal(false)}>Hủy</button>
              <button style={{ ...css.btn(), flex: 1 }} onClick={saveDebt}>Lưu</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL THANH TOÁN NỢ ══ */}
      {payDebt && (
        <div style={css.overlay} onClick={() => setPayId(null)}>
          <div style={css.sheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 36, height: 4, background: "#E2E8F0", borderRadius: 2, margin: "0 auto 20px" }} />
            <h3 style={{ margin: "0 0 4px", fontSize: 17, fontWeight: 800 }}>{payDebt.type === "owed" ? "Thanh toán nợ" : "Thu hồi nợ"}</h3>
            <p style={{ margin: "0 0 16px", fontSize: 13, color: "#64748B" }}>{payDebt.name} · còn {fmt(payDebt.remaining)}</p>
            <label style={css.label}>SỐ TIỀN (đ)</label>
            <input
              style={{ ...css.inp, marginBottom: 10, fontSize: 22, fontWeight: 700, textAlign: "right" }}
              placeholder="0đ" value={payAmt} inputMode="numeric" autoFocus
              onChange={(e) => setPayAmt(fmtInput(e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && savePay()}
            />
            <button onClick={() => setPayAmt(fmtInput(String(payDebt.remaining)))} style={{ fontSize: 12, padding: "5px 12px", borderRadius: 20, border: `1px solid ${PM}`, background: PL, color: PD, cursor: "pointer", marginBottom: 18, fontFamily: "inherit" }}>
              Trả hết ({fmtS(payDebt.remaining)})
            </button>
            <div style={{ display: "flex", gap: 10 }}>
              <button style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1 }} onClick={() => setPayId(null)}>Hủy</button>
              <button style={{ ...css.btn(), flex: 1 }} onClick={savePay}>Xác nhận</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ HỘP XÁC NHẬN ══ */}
      {dlg && (
        <div style={{ ...css.overlay, alignItems: "center", justifyContent: "center" }} onClick={() => setDlg(null)}>
          <div style={{ background: "#fff", borderRadius: 24, padding: 24, width: 300, maxWidth: "90vw", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,.3)" }} onClick={(e) => e.stopPropagation()}>
            <p style={{ fontSize: 40, margin: "0 0 8px" }}>{dlg.icon}</p>
            <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>{dlg.title}</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "#64748B", wordBreak: "break-word" }}>{dlg.text}</p>
            <div style={{ display: "flex", gap: 10 }}>
              <button style={{ ...css.btn("#F1F5F9", "#475569"), flex: 1 }} onClick={() => setDlg(null)}>Hủy</button>
              <button style={{ ...css.btn("#EF4444"), flex: 1 }} onClick={() => { const a = dlg.action; setDlg(null); a(); }}>{dlg.okLabel || "OK"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ══ THANH TAB ══ */}
      <div style={{ display: "flex", borderTop: "1px solid #F1F5F9", position: "sticky", bottom: 0, zIndex: 50, background: "#fff", boxShadow: "0 -4px 20px rgba(0,0,0,.06)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        {TABS.map((t) => (
          <div key={t.id} style={css.tabBtn(tab === t.id)} onClick={() => setTab(t.id)}>
            <span style={{ fontSize: 20 }}>{t.icon}</span>
            <span>{t.label}</span>
          </div>
        ))}
      </div>

      <style>{`
        @keyframes slideDown { from{opacity:0;transform:translateX(-50%) translateY(-10px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.5} }
        ::-webkit-scrollbar { width:4px; height:4px; }
        ::-webkit-scrollbar-track { background:transparent; }
        ::-webkit-scrollbar-thumb { background:#CBD5E1; border-radius:2px; }
        * { -webkit-tap-highlight-color:transparent; box-sizing:border-box; }
      `}</style>
    </div>
  );
}
