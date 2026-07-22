"use client";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { theme } from "../../lib/theme";
import { DEFAULT_PRICING, DEFAULT_SHOP_INFO } from "../../lib/pricing";

const PAY_CASH = "cash";
const PAY_TRANSFER = "transfer";

function fmt(n) {
  return Math.round(n).toLocaleString("th-TH");
}
function pad(n) {
  return String(n).padStart(2, "0");
}
function toDateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function thaiDate(d) {
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543}`;
}
function timeStr(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function PosPage() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [checkedSession, setCheckedSession] = useState(false);
  const [view, setView] = useState("pos");
  const [shopInfo, setShopInfo] = useState(DEFAULT_SHOP_INFO);
  const [pricing, setPricing] = useState(DEFAULT_PRICING);
  const [cart, setCart] = useState([]);
  const [payMethod, setPayMethod] = useState(PAY_CASH);
  const [receipt, setReceipt] = useState(null);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportMode, setReportMode] = useState("day");
  const [reportDate, setReportDate] = useState(new Date());
  const [toast, setToast] = useState("");

  useEffect(() => {
    const raw = sessionStorage.getItem("session");
    if (!raw) {
      router.replace("/login");
      return;
    }
    const parsed = JSON.parse(raw);
    if (parsed.role !== "staff") {
      router.replace("/login");
      return;
    }
    setSession(parsed);
    setCheckedSession(true);
  }, [router]);

  useEffect(() => {
    if (!checkedSession) return;
    (async () => {
      try {
        const [settingsRes, salesRes] = await Promise.all([
          fetch("/api/settings").then((r) => r.json()),
          fetch("/api/sales").then((r) => r.json()),
        ]);
        if (settingsRes.settings) {
          if (settingsRes.settings.pricing) setPricing(settingsRes.settings.pricing);
          setShopInfo({ shopName: settingsRes.settings.shopName, address: settingsRes.settings.address });
        }
        if (salesRes.sales) setSales(salesRes.sales);
      } catch (e) {
        showToast("โหลดข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อ");
      }
      setLoading(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    })();
  }, [checkedSession]);

  const refreshSales = useCallback(async () => {
    try {
      const res = await fetch("/api/sales").then((r) => r.json());
      if (res.sales) setSales(res.sales);
    } catch (e) {}
  }, []);

  useEffect(() => {
    if (!checkedSession) return;
    const interval = setInterval(refreshSales, 15000);
    return () => clearInterval(interval);
  }, [checkedSession, refreshSales]);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2000);
  }, []);

  function logout() {
    sessionStorage.removeItem("session");
    router.replace("/login");
  }

  function addLine(line) {
    setCart((prev) => {
      const existing = prev.find((c) => c.name === line.name && c.price === line.price);
      if (existing) {
        return prev.map((c) => (c === existing ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { ...line, qty: 1 }];
    });
  }

  function addLiquid(item) {
    addLine({ name: item.name, price: item.price, category: "liquid" });
  }

  function addWasher(machine, option) {
    const price = option.promoPrice ?? option.normalPrice;
    const promoApplied = !!option.promoPrice;
    addLine({
      name: `${machine.name} - ${option.label}`,
      price,
      category: "washer",
      promoApplied,
      originalPrice: promoApplied ? option.normalPrice : null,
    });
  }

  function addDryer(dryer) {
    const price = dryer.promoPrice ?? dryer.normalPrice;
    const promoApplied = !!dryer.promoPrice;
    addLine({
      name: dryer.name,
      price,
      category: "dryer",
      promoApplied,
      originalPrice: promoApplied ? dryer.normalPrice : null,
    });
  }

  function addAddon(minutes) {
    addLine({ name: `เพิ่มเวลาอบ ${minutes} นาที`, price: minutes, category: "addon" });
  }

  function changeQty(idx, delta) {
    setCart((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], qty: next[idx].qty + delta };
      if (next[idx].qty <= 0) next.splice(idx, 1);
      return next;
    });
  }
  function removeFromCart(idx) {
    setCart((prev) => prev.filter((_, i) => i !== idx));
  }

  const total = useMemo(() => cart.reduce((sum, c) => sum + c.price * c.qty, 0), [cart]);

  async function completeSale() {
    if (cart.length === 0) {
      showToast("ยังไม่ได้เลือกรายการ");
      return;
    }
    const now = new Date();
    const id = `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;
    const sale = {
      id,
      ts: now.getTime(),
      dateKey: toDateKey(now),
      items: cart,
      total,
      payMethod,
      employeeName: session?.name || "ไม่ระบุ",
    };
    setSales((prev) => [sale, ...prev]);
    setReceipt(sale);
    setCart([]);
    setPayMethod(PAY_CASH);
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sale),
      });
      if (!res.ok) throw new Error("save failed");
    } catch (e) {
      showToast("บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ");
    }
  }

  async function deleteSale(id) {
    setSales((prev) => prev.filter((s) => s.id !== id));
    try {
      await fetch(`/api/sales?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (e) {
      showToast("ลบรายการไม่สำเร็จ");
    }
  }

  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      const d = new Date(s.ts);
      if (reportMode === "day") return toDateKey(d) === toDateKey(reportDate);
      if (reportMode === "month")
        return d.getFullYear() === reportDate.getFullYear() && d.getMonth() === reportDate.getMonth();
      return d.getFullYear() === reportDate.getFullYear();
    });
  }, [sales, reportMode, reportDate]);

  const reportStats = useMemo(() => {
    const cash = filteredSales.filter((s) => s.payMethod === PAY_CASH).reduce((a, s) => a + s.total, 0);
    const transfer = filteredSales.filter((s) => s.payMethod === PAY_TRANSFER).reduce((a, s) => a + s.total, 0);
    return { cash, transfer, total: cash + transfer, count: filteredSales.length };
  }, [filteredSales]);

  function shiftReport(delta) {
    setReportDate((prev) => {
      const d = new Date(prev);
      if (reportMode === "day") d.setDate(d.getDate() + delta);
      else if (reportMode === "month") d.setMonth(d.getMonth() + delta);
      else d.setFullYear(d.getFullYear() + delta);
      return d;
    });
  }

  function reportLabel() {
    if (reportMode === "day") return thaiDate(reportDate);
    if (reportMode === "month") {
      const months = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
      return `${months[reportDate.getMonth()]} ${reportDate.getFullYear() + 543}`;
    }
    return `พ.ศ. ${reportDate.getFullYear() + 543}`;
  }

  function exportToExcel() {
    const rows = filteredSales.map((s) => {
      const d = new Date(s.ts);
      return {
        "วันที่": thaiDate(d),
        "เวลา": timeStr(d),
        "พนักงาน": s.employeeName,
        "รายการ": s.items.map((it) => `${it.name} x${it.qty}`).join(", "),
        "วิธีชำระ": s.payMethod === PAY_CASH ? "เงินสด" : "โอนเงิน",
        "ยอดรวม (บาท)": s.total,
      };
    });
    const cash = filteredSales.filter((s) => s.payMethod === PAY_CASH).reduce((a, s) => a + s.total, 0);
    const transfer = filteredSales.filter((s) => s.payMethod === PAY_TRANSFER).reduce((a, s) => a + s.total, 0);
    rows.push({});
    rows.push({ "วันที่": "สรุป", "รายการ": "เงินสด", "ยอดรวม (บาท)": cash });
    rows.push({ "วันที่": "สรุป", "รายการ": "โอนเงิน", "ยอดรวม (บาท)": transfer });
    rows.push({ "วันที่": "สรุป", "รายการ": "รวมทั้งหมด", "ยอดรวม (บาท)": cash + transfer });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 40 }, { wch: 12 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "ยอดขาย");
    XLSX.writeFile(wb, `ยอดขาย-${reportLabel()}.xlsx`);
  }

  if (!checkedSession || loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: theme.cream }}>
        <p style={{ color: "#5f5e5a" }}>กำลังโหลด...</p>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: theme.cream, paddingBottom: 40 }}>
      <Header shopName={shopInfo.shopName} employeeName={session?.name} view={view} setView={setView} logout={logout} />

      {toast && (
        <div style={{ position: "fixed", top: 70, left: "50%", transform: "translateX(-50%)", background: theme.navyDark, color: "#fff", padding: "8px 18px", borderRadius: 8, fontSize: 14, zIndex: 50 }}>
          {toast}
        </div>
      )}

      <div style={{ maxWidth: 720, margin: "0 auto", padding: 16 }}>
        {view === "pos" && (
          <PosView
            pricing={pricing}
            cart={cart}
            addLiquid={addLiquid}
            addWasher={addWasher}
            addDryer={addDryer}
            addAddon={addAddon}
            changeQty={changeQty}
            removeFromCart={removeFromCart}
            payMethod={payMethod}
            setPayMethod={setPayMethod}
            total={total}
            completeSale={completeSale}
          />
        )}
        {view === "reports" && (
          <ReportsView
            reportMode={reportMode}
            setReportMode={setReportMode}
            reportLabel={reportLabel}
            shiftReport={shiftReport}
            reportStats={reportStats}
            filteredSales={filteredSales}
            deleteSale={deleteSale}
            refreshSales={refreshSales}
            exportToExcel={exportToExcel}
          />
        )}
      </div>

      {receipt && <ReceiptModal sale={receipt} shopInfo={shopInfo} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function Header({ shopName, employeeName, view, setView, logout }) {
  return (
    <div style={{ background: theme.navy, color: "#fff", padding: "14px 16px", position: "sticky", top: 0, zIndex: 30 }}>
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <img src="/logo.png" alt="" style={{ width: 30, height: 30, borderRadius: 6, flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shopName}</p>
              <p style={{ margin: 0, fontSize: 12, color: theme.lightBlue }}>พนักงาน: {employeeName}</p>
            </div>
          </div>
          <button onClick={logout} style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 12, cursor: "pointer" }}>
            ออกจากระบบ
          </button>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <TabButton active={view === "pos"} onClick={() => setView("pos")}>บันทึกรายการ</TabButton>
          <TabButton active={view === "reports"} onClick={() => setView("reports")}>รายงานยอดขาย</TabButton>
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{ flex: 1, padding: "10px 8px", borderRadius: 8, border: "none", fontSize: 14, fontWeight: 500, cursor: "pointer", background: active ? "#fff" : "rgba(255,255,255,0.12)", color: active ? theme.navy : "#fff" }}>
      {children}
    </button>
  );
}

function PosView({ pricing, cart, addLiquid, addWasher, addDryer, addAddon, changeQty, removeFromCart, payMethod, setPayMethod, total, completeSale }) {
  return (
    <div>
      <SectionCard title="น้ำยา">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10 }}>
          {pricing.liquids.map((it) => (
            <PriceButton key={it.id} onClick={() => addLiquid(it)} name={it.name} price={`฿${fmt(it.price)}/${it.unit}`} />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="เครื่องซักผ้า">
        {pricing.washers.map((machine) => (
          <div key={machine.id} style={{ marginBottom: 10 }}>
            <p style={{ margin: "0 0 6px", fontSize: 14, fontWeight: 500, color: theme.ink }}>{machine.name}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
              {machine.options.map((opt) => (
                <PriceButton
                  key={opt.temp}
                  onClick={() => addWasher(machine, opt)}
                  name={opt.label}
                  price={opt.promoPrice ? `฿${fmt(opt.promoPrice)}` : `฿${fmt(opt.normalPrice)}`}
                  strike={opt.promoPrice ? `฿${fmt(opt.normalPrice)}` : null}
                  promo={!!opt.promoPrice}
                />
              ))}
            </div>
          </div>
        ))}
      </SectionCard>

      <SectionCard title="เครื่องอบผ้า">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8, marginBottom: 12 }}>
          {pricing.dryers.map((d) => (
            <PriceButton
              key={d.id}
              onClick={() => addDryer(d)}
              name={d.name}
              price={d.promoPrice ? `฿${fmt(d.promoPrice)}` : `฿${fmt(d.normalPrice)}`}
              strike={d.promoPrice ? `฿${fmt(d.normalPrice)}` : null}
              promo={!!d.promoPrice}
            />
          ))}
        </div>
        <p style={{ margin: "0 0 6px", fontSize: 13, color: "#5f5e5a" }}>เพิ่มเวลาอบ</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
          {pricing.dryerAddons.map((m) => (
            <PriceButton key={m} onClick={() => addAddon(m)} name={`+${m} นาที`} price={`฿${fmt(m)}`} />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="รายการที่เลือก">
        {cart.length === 0 ? (
          <p style={{ color: "#888780", fontSize: 14, margin: "8px 0" }}>ยังไม่มีรายการ แตะรายการด้านบนเพื่อเพิ่ม</p>
        ) : (
          cart.map((c, idx) => (
            <div key={idx} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderBottom: idx < cart.length - 1 ? "0.5px solid #EEEDEA" : "none" }}>
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>
                  {c.name}
                  {c.promoApplied && <span style={{ color: theme.goldDark, fontSize: 12, marginLeft: 6 }}>🎉 โปรโมชั่น</span>}
                </p>
                <p style={{ margin: 0, fontSize: 13, color: "#888780" }}>
                  ฿{fmt(c.price)} / ชิ้น
                  {c.promoApplied && <span style={{ textDecoration: "line-through", marginLeft: 6 }}>฿{fmt(c.originalPrice)}</span>}
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button onClick={() => changeQty(idx, -1)} style={stepBtn}>−</button>
                <span style={{ minWidth: 20, textAlign: "center", fontSize: 14 }}>{c.qty}</span>
                <button onClick={() => changeQty(idx, 1)} style={stepBtn}>+</button>
                <span style={{ fontSize: 14, fontWeight: 500, minWidth: 60, textAlign: "right" }}>฿{fmt(c.price * c.qty)}</span>
                <button onClick={() => removeFromCart(idx)} style={{ ...stepBtn, border: "none", color: theme.danger }}>
                  <i className="ti ti-trash" style={{ fontSize: 15 }} aria-hidden="true"></i>
                </button>
              </div>
            </div>
          ))
        )}
      </SectionCard>

      <SectionCard title="วิธีชำระเงิน">
        <div style={{ display: "flex", gap: 10 }}>
          <PayButton active={payMethod === PAY_CASH} onClick={() => setPayMethod(PAY_CASH)}>เงินสด</PayButton>
          <PayButton active={payMethod === PAY_TRANSFER} onClick={() => setPayMethod(PAY_TRANSFER)}>โอนเงิน</PayButton>
        </div>
      </SectionCard>

      <div style={{ position: "sticky", bottom: 12, marginTop: 16, background: "#fff", border: `1px solid ${theme.lightBlue}`, borderRadius: 12, padding: "14px 16px", boxShadow: "0 4px 16px rgba(18,84,158,0.12)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
          <span style={{ fontSize: 14, color: "#5f5e5a" }}>ยอดรวม</span>
          <span style={{ fontSize: 26, fontWeight: 500, color: theme.navy }}>฿{fmt(total)}</span>
        </div>
        <button onClick={completeSale} style={{ width: "100%", padding: 13, borderRadius: 8, border: "none", background: theme.navy, color: "#fff", fontSize: 15, fontWeight: 500, cursor: "pointer" }}>
          บันทึกและออกใบเสร็จ
        </button>
      </div>
    </div>
  );
}

function PriceButton({ onClick, name, price, strike, promo }) {
  return (
    <button onClick={onClick} style={{ textAlign: "left", padding: 12, borderRadius: 12, border: promo ? `1.5px solid ${theme.gold}` : "0.5px solid #D3D1C7", background: promo ? "#FFF8ED" : "#fff", cursor: "pointer", position: "relative" }}>
      {promo && (
        <span style={{ position: "absolute", top: -8, right: 8, background: theme.gold, color: "#fff", fontSize: 10, padding: "2px 6px", borderRadius: 6 }}>โปร</span>
      )}
      <p style={{ margin: 0, fontSize: 14, fontWeight: 500, color: theme.ink }}>{name}</p>
      <p style={{ margin: "4px 0 0", fontSize: 14 }}>
        <span style={{ color: promo ? theme.goldDark : "#5f5e5a", fontWeight: promo ? 600 : 400 }}>{price}</span>
        {strike && <span style={{ textDecoration: "line-through", color: "#aaa", fontSize: 12, marginLeft: 6 }}>{strike}</span>}
      </p>
    </button>
  );
}

function PayButton({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{ flex: 1, padding: 12, borderRadius: 10, cursor: "pointer", border: active ? `2px solid ${theme.navy}` : "0.5px solid #D3D1C7", background: active ? theme.lightBlue : "#fff", color: active ? theme.navyDark : theme.ink, fontSize: 14, fontWeight: 500 }}>
      {children}
    </button>
  );
}

function ReceiptModal({ sale, shopInfo, onClose }) {
  const d = new Date(sale.ts);
  const hasPromo = sale.items.some((it) => it.promoApplied);
  const savings = sale.items.reduce((sum, it) => (it.promoApplied ? sum + (it.originalPrice - it.price) * it.qty : sum), 0);
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
        <div id="receipt-print" style={{ background: "#fff", borderRadius: 12, padding: "20px 18px", width: 320, maxWidth: "100%", overflowY: "auto", fontFamily: "'Noto Sans Thai', monospace" }}>
          <div style={{ textAlign: "center", marginBottom: 10 }}>
            <img src="/logo.png" alt="" style={{ width: 64, height: 64, margin: "0 auto 6px", display: "block" }} />
            <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>{shopInfo.shopName}</p>
            <p style={{ margin: "4px 0 0", fontSize: 11, color: "#5f5e5a", lineHeight: 1.4 }}>{shopInfo.address}</p>
          </div>
          <div style={{ borderTop: "1px dashed #999", margin: "10px 0" }} />
          <p style={{ fontSize: 12, margin: "0 0 2px" }}>วันที่: {thaiDate(d)} {timeStr(d)} น.</p>
          <p style={{ fontSize: 12, margin: 0 }}>พนักงาน: {sale.employeeName}</p>
          <div style={{ borderTop: "1px dashed #999", margin: "10px 0" }} />
          {sale.items.map((it, i) => (
            <div key={i} style={{ marginBottom: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span>{it.name} x{it.qty}</span>
                <span>฿{fmt(it.price * it.qty)}</span>
              </div>
              {it.category === "washer" || it.category === "dryer" ? (
                <p style={{ margin: "1px 0 0", fontSize: 10, color: it.promoApplied ? theme.goldDark : "#999" }}>
                  {it.promoApplied ? `🎉 ใช้โปรโมชั่น (ราคาปกติ ฿${fmt(it.originalPrice)})` : "ไม่มีโปรโมชั่น"}
                </p>
              ) : null}
            </div>
          ))}
          <div style={{ borderTop: "1px dashed #999", margin: "10px 0" }} />
          {hasPromo && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: theme.goldDark, marginBottom: 4 }}>
              <span>ประหยัดจากโปรโมชั่น</span>
              <span>฿{fmt(savings)}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 17, fontWeight: 700 }}>
            <span>รวมทั้งสิ้น</span>
            <span>฿{fmt(sale.total)}</span>
          </div>
          <p style={{ fontSize: 12, color: "#5f5e5a", marginTop: 6 }}>ชำระโดย: {sale.payMethod === PAY_CASH ? "เงินสด" : "โอนเงิน"}</p>
          <div style={{ borderTop: "1px dashed #999", margin: "10px 0" }} />
          <p style={{ textAlign: "center", fontSize: 13, margin: 0 }}>ขอบพระคุณที่มาใช้บริการ</p>
          <p style={{ textAlign: "center", fontSize: 13, margin: "2px 0 0", fontWeight: 700 }}>เป๋าตุง Wash & Dry</p>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button onClick={() => window.print()} style={{ ...ghostBtnSm, flex: 1, padding: 10, background: "#fff" }}>
            <i className="ti ti-printer" style={{ marginRight: 6 }} aria-hidden="true"></i>พิมพ์
          </button>
          <button onClick={onClose} style={{ flex: 1, padding: 10, borderRadius: 8, border: "none", background: theme.navy, color: "#fff", fontWeight: 500, cursor: "pointer" }}>ปิด</button>
        </div>
      </div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #receipt-print, #receipt-print * { visibility: visible; }
          #receipt-print { position: fixed; top: 0; left: 0; width: 80mm; padding: 4mm; }
        }
      `}</style>
    </div>
  );
}

function ReportsView({ reportMode, setReportMode, reportLabel, shiftReport, reportStats, filteredSales, deleteSale, refreshSales, exportToExcel }) {
  return (
    <div>
      <SectionCard title="ช่วงเวลา" action={
        <button onClick={refreshSales} style={ghostBtnSm}><i className="ti ti-refresh" style={{ fontSize: 15, marginRight: 4 }} aria-hidden="true"></i>รีเฟรช</button>
      }>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {[["day", "รายวัน"], ["month", "รายเดือน"], ["year", "รายปี"]].map(([key, label]) => (
            <button key={key} onClick={() => setReportMode(key)} style={{ flex: 1, padding: 8, borderRadius: 8, cursor: "pointer", fontSize: 13, border: reportMode === key ? `2px solid ${theme.navy}` : "0.5px solid #D3D1C7", background: reportMode === key ? theme.lightBlue : "#fff", color: reportMode === key ? theme.navyDark : theme.ink, fontWeight: 500 }}>{label}</button>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <button onClick={() => shiftReport(-1)} style={stepBtn}><i className="ti ti-chevron-left"></i></button>
          <span style={{ fontSize: 15, fontWeight: 500 }}>{reportLabel()}</span>
          <button onClick={() => shiftReport(1)} style={stepBtn}><i className="ti ti-chevron-right"></i></button>
        </div>
      </SectionCard>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10, marginBottom: 14 }}>
        <MetricCard label="ยอดรวมทั้งหมด" value={`฿${fmt(reportStats.total)}`} />
        <MetricCard label="จำนวนรายการ" value={reportStats.count} />
        <MetricCard label="เงินสด" value={`฿${fmt(reportStats.cash)}`} />
        <MetricCard label="โอนเงิน" value={`฿${fmt(reportStats.transfer)}`} />
      </div>

      <SectionCard title={`รายการ (${filteredSales.length})`} action={
        filteredSales.length > 0 && (
          <button onClick={exportToExcel} style={ghostBtnSm}><i className="ti ti-download" style={{ fontSize: 15, marginRight: 4 }} aria-hidden="true"></i>Excel</button>
        )
      }>
        {filteredSales.length === 0 ? (
          <p style={{ color: "#888780", fontSize: 14 }}>ไม่มีรายการในช่วงนี้</p>
        ) : (
          filteredSales.map((s) => {
            const d = new Date(s.ts);
            return (
              <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "0.5px solid #EEEDEA" }}>
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 14 }}>{timeStr(d)} • {s.employeeName} • {s.items.map((it) => `${it.name}x${it.qty}`).join(", ")}</p>
                  <p style={{ margin: 0, fontSize: 12, color: "#888780" }}>{s.payMethod === PAY_CASH ? "เงินสด" : "โอนเงิน"}</p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>฿{fmt(s.total)}</span>
                  <button onClick={() => deleteSale(s.id)} style={{ ...stepBtn, border: "none", color: theme.danger }}>
                    <i className="ti ti-trash" style={{ fontSize: 15 }} aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </SectionCard>
    </div>
  );
}

function MetricCard({ label, value }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${theme.lightBlue}`, borderRadius: 12, padding: "12px 14px" }}>
      <p style={{ margin: 0, fontSize: 12, color: "#888780" }}>{label}</p>
      <p style={{ margin: "4px 0 0", fontSize: 20, fontWeight: 500, color: theme.navy }}>{value}</p>
    </div>
  );
}

function SectionCard({ title, children, action }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${theme.lightBlue}`, borderRadius: 12, padding: "14px 16px", marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: theme.ink }}>{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

const ghostBtnSm = { padding: "8px 12px", borderRadius: 8, border: "1px solid #B4B2A9", background: "#fff", fontSize: 13, cursor: "pointer", color: "#2C2C2A", whiteSpace: "nowrap" };
const stepBtn = { width: 28, height: 28, borderRadius: 6, border: "0.5px solid #D3D1C7", background: "#fff", cursor: "pointer", fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center" };
