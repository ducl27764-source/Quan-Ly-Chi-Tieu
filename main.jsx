import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

// Bắt lỗi bất ngờ để người dùng không gặp màn hình trắng
class ErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(e) { console.error(e); }
  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ fontFamily: "system-ui,sans-serif", textAlign: "center", padding: 40 }}>
        <p style={{ fontSize: 44, margin: 0 }}>😵</p>
        <p>Có lỗi xảy ra. Dữ liệu của bạn vẫn an toàn trên đám mây.</p>
        <button
          onClick={() => window.location.reload()}
          style={{ background: "#F97316", color: "#fff", border: "none", borderRadius: 12, padding: "12px 24px", fontSize: 15, fontWeight: 700, cursor: "pointer" }}
        >Tải lại trang</button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")).render(
  <ErrorBoundary><App /></ErrorBoundary>
);
