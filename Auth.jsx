import { useState } from "react";
import { supabase } from "./supabaseClient";

const P = "#F97316", PD = "#C2410C";
const box = { fontFamily: "'Segoe UI',system-ui,sans-serif", maxWidth: 420, margin: "0 auto", minHeight: "100dvh", display: "flex", flexDirection: "column", justifyContent: "center", padding: 20, boxSizing: "border-box" };
const inp = { width: "100%", border: "1.5px solid #E2E8F0", borderRadius: 14, padding: "12px 14px", fontSize: 16, outline: "none", boxSizing: "border-box", background: "#fff", fontFamily: "inherit", marginBottom: 10 };
const btn = { width: "100%", background: `linear-gradient(135deg,${P},${PD})`, color: "#fff", border: "none", borderRadius: 14, padding: 14, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const link = { background: "none", border: "none", color: PD, cursor: "pointer", fontSize: 13, fontFamily: "inherit", padding: 6 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function viMsg(m = "") {
  if (/invalid login/i.test(m)) return "Sai email hoặc mật khẩu";
  if (/not confirmed/i.test(m)) return "Bạn chưa xác nhận email. Hãy kiểm tra hộp thư (cả mục spam).";
  if (/rate limit|too many|security purposes/i.test(m)) return "Thao tác quá nhiều lần, vui lòng thử lại sau ít phút";
  if (/already/i.test(m)) return "Email này đã được đăng ký";
  if (/password/i.test(m)) return "Mật khẩu quá yếu hoặc không hợp lệ";
  return "Có lỗi xảy ra, vui lòng thử lại";
}

function Msg({ msg }) {
  if (!msg) return null;
  const ok = msg.t === "ok";
  return (
    <p style={{ margin: "0 0 12px", padding: "10px 12px", borderRadius: 12, fontSize: 13, background: ok ? "#D1FAE5" : "#FEE2E2", color: ok ? "#065F46" : "#991B1B" }}>
      {msg.m}
    </p>
  );
}

function Header({ title, sub }) {
  return (
    <div style={{ textAlign: "center", marginBottom: 22 }}>
      <p style={{ fontSize: 48, margin: 0 }}>💰</p>
      <h1 style={{ margin: "4px 0", fontSize: 24, color: PD }}>{title}</h1>
      <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>{sub}</p>
    </div>
  );
}

export function AuthScreen() {
  const [mode, setMode] = useState("login"); // login | signup | forgot
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const go = (m) => { setMode(m); setMsg(null); };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setMsg(null);
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setMsg({ t: "err", m: "Email không hợp lệ" });
    if (mode === "signup" && pw.length < 8) return setMsg({ t: "err", m: "Mật khẩu tối thiểu 8 ký tự" });
    if (mode === "login" && !pw) return setMsg({ t: "err", m: "Vui lòng nhập mật khẩu" });

    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
        if (error) throw error;
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: em, password: pw, options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          throw new Error("already registered");
        }
        if (!data.session) {
          setMsg({ t: "ok", m: "Đã gửi email xác nhận. Hãy mở thư và bấm vào liên kết để kích hoạt tài khoản." });
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin });
        if (error) throw error;
        setMsg({ t: "ok", m: "Nếu email tồn tại, bạn sẽ nhận được thư đặt lại mật khẩu." });
      }
    } catch (err) {
      setMsg({ t: "err", m: viMsg(err && err.message) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={box}>
      <Header title="Sổ Thu Chi" sub="Ghi chép thu chi, dữ liệu lưu an toàn trên đám mây" />
      <form onSubmit={submit} style={{ background: "#fff", borderRadius: 24, padding: 20, boxShadow: "0 4px 20px rgba(0,0,0,.08)" }}>
        <h2 style={{ margin: "0 0 14px", fontSize: 17 }}>
          {mode === "login" ? "Đăng nhập" : mode === "signup" ? "Tạo tài khoản" : "Quên mật khẩu"}
        </h2>
        <Msg msg={msg} />
        <input style={inp} type="email" placeholder="Email" autoComplete="email" maxLength={254}
          value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== "forgot" && (
          <div style={{ position: "relative" }}>
            <input style={{ ...inp, paddingRight: 48 }} type={show ? "text" : "password"}
              placeholder={mode === "signup" ? "Mật khẩu (tối thiểu 8 ký tự)" : "Mật khẩu"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"} maxLength={72}
              value={pw} onChange={(e) => setPw(e.target.value)} />
            <button type="button" onClick={() => setShow((s) => !s)}
              style={{ position: "absolute", right: 10, top: 8, background: "none", border: "none", fontSize: 18, cursor: "pointer" }}
              aria-label="Hiện/ẩn mật khẩu">{show ? "🙈" : "👁"}</button>
          </div>
        )}
        <button type="submit" disabled={busy} style={{ ...btn, opacity: busy ? .7 : 1, marginTop: 4 }}>
          {busy ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : mode === "signup" ? "Đăng ký" : "Gửi email đặt lại"}
        </button>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, flexWrap: "wrap" }}>
          {mode === "login" ? (
            <>
              <button type="button" style={link} onClick={() => go("signup")}>Chưa có tài khoản? Đăng ký</button>
              <button type="button" style={link} onClick={() => go("forgot")}>Quên mật khẩu?</button>
            </>
          ) : (
            <button type="button" style={link} onClick={() => go("login")}>← Quay lại đăng nhập</button>
          )}
        </div>
      </form>
    </div>
  );
}

export function ResetPasswordScreen({ onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (pw.length < 8) return setMsg({ t: "err", m: "Mật khẩu tối thiểu 8 ký tự" });
    if (pw !== pw2) return setMsg({ t: "err", m: "Hai mật khẩu không khớp" });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ t: "err", m: viMsg(error.message) });
    onDone();
  };

  return (
    <div style={box}>
      <Header title="Đặt mật khẩu mới" sub="Nhập mật khẩu mới cho tài khoản của bạn" />
      <form onSubmit={submit} style={{ background: "#fff", borderRadius: 24, padding: 20, boxShadow: "0 4px 20px rgba(0,0,0,.08)" }}>
        <Msg msg={msg} />
        <input style={inp} type="password" placeholder="Mật khẩu mới (tối thiểu 8 ký tự)" autoComplete="new-password" maxLength={72}
          value={pw} onChange={(e) => setPw(e.target.value)} />
        <input style={inp} type="password" placeholder="Nhập lại mật khẩu" autoComplete="new-password" maxLength={72}
          value={pw2} onChange={(e) => setPw2(e.target.value)} />
        <button type="submit" disabled={busy} style={{ ...btn, opacity: busy ? .7 : 1 }}>
          {busy ? "Đang lưu…" : "Lưu mật khẩu"}
        </button>
        <div style={{ textAlign: "center", marginTop: 10 }}>
          <button type="button" style={link} onClick={() => supabase.auth.signOut({ scope: "local" })}>Hủy</button>
        </div>
      </form>
    </div>
  );
}
