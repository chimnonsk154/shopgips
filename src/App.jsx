import { useState, useEffect, useRef, useCallback } from "react";
import { fetchCollection, saveItem, deleteItem } from "./firebase";

const SHOP_PASSWORD = "shopgips";
const BAGS_COLLECTION = "bags";
const STICKERS_COLLECTION = "stickers";

const TIER_LABEL = { S: "Nhỏ (S)", M: "Vừa (M)", L: "Lớn (L)" };
const TIER_COLOR = {
  S: { bg: "#1f2e22", text: "#9fcf85" },
  M: { bg: "#2e2616", text: "#ffc15e" },
  L: { bg: "#33201a", text: "#ff8f63" },
};

function fmt(n) {
  return Number(n || 0).toLocaleString("vi-VN") + "đ";
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function encodeBagImage(img, maxDim = 700) {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.82);
}

function processStickerImage(img, maxDim = 520) {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  let w = Math.round(img.naturalWidth * scale);
  let h = Math.round(img.naturalHeight * scale);
  if (w < 1) w = 1;
  if (h < 1) h = 1;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let transparentCount = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) transparentCount++;
  }
  if (transparentCount / (w * h) > 0.03) {
    return canvas.toDataURL("image/png");
  }

  const threshold = 30;
  const ps = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const corners = [
    [0, 0],
    [w - ps, 0],
    [0, h - ps],
    [w - ps, h - ps],
  ];
  const patches = [];
  corners.forEach(([cx, cy]) => {
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let y = cy; y < cy + ps; y++) {
      for (let x = cx; x < cx + ps; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = (y * w + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n++;
      }
    }
    if (n > 0) patches.push([r / n, g / n, b / n]);
  });

  const t2 = threshold * threshold * 3;
  function colorMatches(i) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    for (const [pr, pg, pb] of patches) {
      const dr = r - pr,
        dg = g - pg,
        db = b - pb;
      if (dr * dr + dg * dg + db * db < t2) return true;
    }
    return false;
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0,
    qTail = 0;
  function tryEnqueue(x, y) {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    const i = idx * 4;
    if (colorMatches(i)) {
      visited[idx] = 1;
      queue[qTail++] = idx;
    }
  }
  for (let x = 0; x < w; x++) {
    tryEnqueue(x, 0);
    tryEnqueue(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryEnqueue(0, y);
    tryEnqueue(w - 1, y);
  }
  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % w,
      y = (idx - x) / w;
    tryEnqueue(x + 1, y);
    tryEnqueue(x - 1, y);
    tryEnqueue(x, y + 1);
    tryEnqueue(x, y - 1);
  }

  for (let idx = 0; idx < w * h; idx++) {
    if (visited[idx]) data[idx * 4 + 3] = 0;
  }

  const alphaCopy = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) alphaCopy[i] = data[i * 4 + 3];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (alphaCopy[idx] === 0) continue;
      const neighborTransparent =
        alphaCopy[idx - 1] === 0 ||
        alphaCopy[idx + 1] === 0 ||
        alphaCopy[idx - w] === 0 ||
        alphaCopy[idx + w] === 0;
      if (neighborTransparent) {
        data[idx * 4 + 3] = Math.round(alphaCopy[idx] * 0.75);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  let minX = w,
    minY = h,
    maxX = 0,
    maxY = 0,
    found = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  }
  const pad = Math.round(Math.max(2, Math.min(w, h) * 0.015));
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = cw;
  outCanvas.height = ch;
  const outCtx = outCanvas.getContext("2d");
  outCtx.putImageData(imgData, -minX, -minY);

  return outCanvas.toDataURL("image/png");
}

function drawImgOnCtx(ctx, src, left, top, w, h, rotationDeg) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      ctx.save();
      ctx.translate(left + w / 2, top + h / 2);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
      ctx.restore();
      resolve();
    };
    im.src = src;
  });
}

const DEFAULT_BAG_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="460" viewBox="0 0 400 460">
      <rect width="400" height="460" fill="#ffffff"/>
      <path d="M70 140 L80 90 Q85 60 130 60 L270 60 Q315 60 320 90 L330 140 Z" fill="none" stroke="#cfcabf" stroke-width="3"/>
      <rect x="55" y="140" width="290" height="290" rx="10" fill="#fbfbf9" stroke="#cfcabf" stroke-width="3"/>
    </svg>`
  );

export default function StickerBagStudio() {
  const [mode, setMode] = useState("customer");
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [pwInput, setPwInput] = useState("");
  const [pwError, setPwError] = useState("");

  const [bags, setBags] = useState([]);
  const [stickers, setStickers] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [bagsList, stickersList] = await Promise.all([
          fetchCollection(BAGS_COLLECTION),
          fetchCollection(STICKERS_COLLECTION),
        ]);
        if (!alive) return;
        setBags(bagsList);
        setStickers(stickersList);
      } catch (e) {
        setStorageError(true);
      } finally {
        if (alive) setLoaded(true);
      }
    }
    load();
    return () => {
      alive = false;
    };
  }, []);

  const addBag = useCallback(async (bag) => {
    setBags((prev) => [...prev, bag]);
    try {
      await saveItem(BAGS_COLLECTION, bag);
    } catch (e) {
      setStorageError(true);
    }
  }, []);

  const removeBag = useCallback(async (id) => {
    setBags((prev) => prev.filter((b) => b.id !== id));
    try {
      await deleteItem(BAGS_COLLECTION, id);
    } catch (e) {
      setStorageError(true);
    }
  }, []);

  const addSticker = useCallback(async (stk) => {
    setStickers((prev) => [...prev, stk]);
    try {
      await saveItem(STICKERS_COLLECTION, stk);
    } catch (e) {
      setStorageError(true);
    }
  }, []);

  const removeSticker = useCallback(async (id) => {
    setStickers((prev) => prev.filter((s) => s.id !== id));
    try {
      await deleteItem(STICKERS_COLLECTION, id);
    } catch (e) {
      setStorageError(true);
    }
  }, []);

  function handleUnlock() {
    if (pwInput === SHOP_PASSWORD) {
      setAdminUnlocked(true);
      setPwError("");
      setPwInput("");
    } else {
      setPwError("Sai mật khẩu, thử lại nhé.");
    }
  }

  return (
    <div
      style={{
        fontFamily: "'Inter', system-ui, sans-serif",
        background: "#1c1a17",
        color: "#f5f0e8",
        minHeight: "100vh",
        width: "100%",
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; }
        .ssb-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
        .ssb-scroll::-webkit-scrollbar-track { background: transparent; }
        .ssb-scroll::-webkit-scrollbar-thumb { background: #3a3631; border-radius: 5px; }
        input[type=range]::-webkit-slider-thumb {
          -webkit-appearance: none; width: 15px; height: 15px; border-radius: 50%;
          background: #ff6b35; cursor: pointer; border: 2px solid #1c1a17;
        }
        input[type=range] { -webkit-appearance: none; height: 4px; background: #3a3631; border-radius: 2px; outline: none; }
      `}</style>

      <TopBar mode={mode} setMode={setMode} adminUnlocked={adminUnlocked} />

      {storageError && (
        <div
          style={{
            background: "#33201a",
            color: "#ff8f63",
            fontSize: 12.5,
            padding: "10px 24px",
            borderBottom: "1px solid #3a3631",
          }}
        >
          Không kết nối được với Firebase lúc này. Kiểm tra lại config trong src/firebase.js và rules Firestore — một số thay đổi có thể chưa được lưu.
        </div>
      )}

      {!loaded ? (
        <div style={{ padding: 60, textAlign: "center", color: "#9a9388", fontSize: 13 }}>
          Đang tải dữ liệu shop…
        </div>
      ) : mode === "customer" ? (
        <CustomerFlow bags={bags} stickers={stickers} />
      ) : adminUnlocked ? (
        <AdminPanel
          bags={bags}
          stickers={stickers}
          addBag={addBag}
          removeBag={removeBag}
          addSticker={addSticker}
          removeSticker={removeSticker}
        />
      ) : (
        <PasswordGate
          pwInput={pwInput}
          setPwInput={setPwInput}
          pwError={pwError}
          onSubmit={handleUnlock}
        />
      )}
    </div>
  );
}

function TopBar({ mode, setMode, adminUnlocked }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 24px",
        borderBottom: "1px solid #3a3631",
        background: "#252220",
        position: "sticky",
        top: 0,
        zIndex: 100,
        flexWrap: "wrap",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
          <path
            d="M5 9l1-4a2 2 0 012-2h8a2 2 0 012 2l1 4M5 9h14l-1 11a2 2 0 01-2 2H8a2 2 0 01-2-2L5 9z"
            stroke="#FF6B35"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="13" r="2.4" fill="#FF6B35" />
        </svg>
        <span
          style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 17,
            fontWeight: 700,
            letterSpacing: "-0.01em",
          }}
        >
          Studio Túi Sticker
        </span>
      </div>
      <div
        style={{
          display: "flex",
          gap: 6,
          background: "#2c2825",
          borderRadius: 8,
          padding: 3,
          border: "1px solid #3a3631",
        }}
      >
        <button
          onClick={() => setMode("customer")}
          style={{
            background: mode === "customer" ? "#ff6b35" : "none",
            color: mode === "customer" ? "#1c1a17" : "#9a9388",
            border: "none",
            fontSize: 12.5,
            fontWeight: 600,
            padding: "7px 14px",
            borderRadius: 6,
            cursor: "pointer",
            fontFamily: "'Inter', sans-serif",
          }}
        >
          Khách thiết kế
        </button>
        <button
          onClick={() => setMode("admin")}
          style={{
            background: mode === "admin" ? "#ff6b35" : "none",
            color: mode === "admin" ? "#1c1a17" : "#9a9388",
            border: "none",
            fontSize: 12.5,
            fontWeight: 600,
            padding: "7px 14px",
            borderRadius: 6,
            cursor: "pointer",
            fontFamily: "'Inter', sans-serif",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {!adminUnlocked && (
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="5" y="11" width="14" height="9" rx="1.5" />
              <path d="M8 11V7a4 4 0 018 0v4" />
            </svg>
          )}
          Quản lý shop
        </button>
      </div>
    </div>
  );
}

function PasswordGate({ pwInput, setPwInput, pwError, onSubmit }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "60vh",
        padding: 20,
      }}
    >
      <div
        style={{
          background: "#252220",
          border: "1px solid #3a3631",
          borderRadius: 14,
          padding: 28,
          maxWidth: 340,
          width: "100%",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: "50%",
            background: "#2c2825",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 14px",
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff6b35" strokeWidth="1.8">
            <rect x="5" y="11" width="14" height="9" rx="1.5" />
            <path d="M8 11V7a4 4 0 018 0v4" />
          </svg>
        </div>
        <h3 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 16, margin: "0 0 4px" }}>
          Khu vực quản lý shop
        </h3>
        <p style={{ fontSize: 12.5, color: "#9a9388", margin: "0 0 18px" }}>
          Nhập mật khẩu để thêm hoặc sửa mẫu túi, sticker.
        </p>
        <input
          type="password"
          value={pwInput}
          onChange={(e) => setPwInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSubmit()}
          placeholder="Mật khẩu"
          style={{
            width: "100%",
            background: "#2c2825",
            border: "1px solid " + (pwError ? "#ff6b35" : "#3a3631"),
            color: "#f5f0e8",
            padding: "10px 12px",
            borderRadius: 7,
            fontSize: 13,
            marginBottom: pwError ? 8 : 14,
            outline: "none",
          }}
        />
        {pwError && (
          <p style={{ fontSize: 12, color: "#ff8f63", margin: "0 0 14px" }}>{pwError}</p>
        )}
        <button
          onClick={onSubmit}
          style={{
            width: "100%",
            padding: 11,
            borderRadius: 8,
            border: "none",
            background: "#ff6b35",
            color: "#1c1a17",
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 13.5,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Vào trang quản lý
        </button>
      </div>
    </div>
  );
}

function CustomerFlow({ bags, stickers }) {
  const [step, setStep] = useState(1);
  const [selectedBag, setSelectedBag] = useState(null);
  const [placed, setPlaced] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [activeCategory, setActiveCategory] = useState("all");
  const [showCheckout, setShowCheckout] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custNote, setCustNote] = useState("");

  const canvasWrapRef = useRef(null);
  const canvasSize = { w: 360, h: 410 };
  const zRef = useRef(1);

  function pickBag(bag) {
    setSelectedBag(bag);
    setPlaced([]);
    setStep(2);
  }

  function placeSticker(stk) {
    setStep(3);
    const base = Math.min(canvasSize.w, canvasSize.h) * 0.24;
    const entry = {
      uid: uid(),
      stickerId: stk.id,
      name: stk.name,
      price: stk.price,
      tier: stk.tier,
      img: stk.img,
      left: canvasSize.w / 2 - base / 2 + (Math.random() * 40 - 20),
      top: canvasSize.h / 2 - base / 2 + (Math.random() * 40 - 20),
      w: base,
      h: base,
      rotation: 0,
      z: ++zRef.current,
    };
    setPlaced((p) => [...p, entry]);
    setSelectedId(entry.uid);
  }

  function updatePlaced(targetUid, patch) {
    setPlaced((list) => list.map((p) => (p.uid === targetUid ? { ...p, ...patch } : p)));
  }

  function removePlaced(targetUid) {
    setPlaced((list) => list.filter((p) => p.uid !== targetUid));
  }

  function bringToFront(targetUid) {
    const z = ++zRef.current;
    updatePlaced(targetUid, { z });
  }

  const subtotal = placed.reduce((sum, p) => sum + (Number(p.price) || 0), 0);
  const bagPrice = selectedBag ? Number(selectedBag.price) || 0 : 0;
  const grandTotal = bagPrice + subtotal;

  async function openCheckout() {
    const canvas = document.createElement("canvas");
    canvas.width = canvasSize.w;
    canvas.height = canvasSize.h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);
    await drawImgOnCtx(ctx, selectedBag.img, 0, 0, canvasSize.w, canvasSize.h, 0);
    const sorted = [...placed].sort((a, b) => a.z - b.z);
    for (const p of sorted) {
      await drawImgOnCtx(ctx, p.img, p.left, p.top, p.w, p.h, p.rotation);
    }
    setPreviewUrl(canvas.toDataURL("image/png"));
    setShowCheckout(true);
  }

  function downloadDesign() {
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = `thiet-ke-tui${custName ? "-" + custName.replace(/\s+/g, "-") : ""}.png`;
    a.click();
  }

  const categories = ["all", ...new Set(stickers.map((s) => s.category || "Khác"))];
  const filteredStickers =
    activeCategory === "all"
      ? stickers
      : stickers.filter((s) => (s.category || "Khác") === activeCategory);

  return (
    <div style={{ display: "flex", minHeight: "calc(100vh - 57px)" }}>
      <StepRail step={step} hasPlaced={placed.length > 0} />

      {step === 1 ? (
        <div style={{ padding: "26px 28px", maxWidth: 900, flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "'Space Grotesk', sans-serif", marginBottom: 4 }}>
            Chọn mẫu túi
          </div>
          <p style={{ fontSize: 13, color: "#9a9388", marginBottom: 20 }}>
            Chọn loại túi bạn muốn đặt, sau đó thiết kế sticker lên đó.
          </p>
          {bags.length === 0 ? (
            <EmptyState text="Shop chưa thêm mẫu túi nào. Vui lòng quay lại sau." />
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
                gap: 14,
              }}
            >
              {bags.map((bag) => (
                <div
                  key={bag.id}
                  onClick={() => pickBag(bag)}
                  style={{
                    background: "#252220",
                    border: "2px solid #3a3631",
                    borderRadius: 12,
                    padding: 14,
                    cursor: "pointer",
                    textAlign: "center",
                    transition: "border-color .15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#b6491f")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#3a3631")}
                >
                  <img
                    src={bag.img}
                    alt={bag.name}
                    style={{
                      width: "100%",
                      height: 130,
                      objectFit: "contain",
                      marginBottom: 10,
                      background: "#fff",
                      borderRadius: 6,
                    }}
                  />
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{bag.name}</div>
                  <div
                    style={{
                      fontSize: 12,
                      color: "#ff6b35",
                      fontFamily: "'JetBrains Mono', monospace",
                      marginTop: 2,
                    }}
                  >
                    {fmt(bag.price)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flex: 1, minHeight: "calc(100vh - 57px)", flexWrap: "wrap" }}>
          <div style={{ width: 280, minWidth: 240, background: "#252220", borderRight: "1px solid #3a3631", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "18px 18px 10px", borderBottom: "1px solid #3a3631" }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Thư viện sticker</h3>
              <p style={{ fontSize: 11.5, color: "#9a9388", margin: "4px 0 0" }}>Bấm để dán lên túi</p>
            </div>
            <div style={{ display: "flex", gap: 6, padding: "12px 18px 0", flexWrap: "wrap" }}>
              {categories.map((c) => (
                <button
                  key={c}
                  onClick={() => setActiveCategory(c)}
                  style={{
                    background: activeCategory === c ? "#ff6b35" : "#2c2825",
                    color: activeCategory === c ? "#1c1a17" : "#9a9388",
                    border: "1px solid " + (activeCategory === c ? "#ff6b35" : "#3a3631"),
                    fontSize: 11,
                    padding: "5px 10px",
                    borderRadius: 20,
                    cursor: "pointer",
                  }}
                >
                  {c === "all" ? "Tất cả" : c}
                </button>
              ))}
            </div>
            <div
              className="ssb-scroll"
              style={{
                flex: 1,
                overflowY: "auto",
                padding: 14,
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                alignContent: "start",
              }}
            >
              {filteredStickers.length === 0 ? (
                <div style={{ gridColumn: "1/-1" }}>
                  <EmptyState text="Chưa có sticker nào trong danh mục này." small />
                </div>
              ) : (
                filteredStickers.map((stk) => (
                  <div
                    key={stk.id}
                    onClick={() => placeSticker(stk)}
                    style={{
                      background: "#2c2825",
                      border: "1px solid #3a3631",
                      borderRadius: 10,
                      padding: 8,
                      cursor: "pointer",
                      textAlign: "center",
                      position: "relative",
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: 5,
                        left: 5,
                        fontSize: 8.5,
                        fontFamily: "'JetBrains Mono', monospace",
                        padding: "2px 5px",
                        borderRadius: 4,
                        fontWeight: 600,
                        background: TIER_COLOR[stk.tier]?.bg,
                        color: TIER_COLOR[stk.tier]?.text,
                      }}
                    >
                      {stk.tier}
                    </span>
                    <img src={stk.img} alt={stk.name} style={{ width: "100%", height: 64, objectFit: "contain", marginBottom: 6 }} />
                    <div style={{ fontSize: 11, color: "#f5f0e8", lineHeight: 1.3, minHeight: 14 }}>{stk.name}</div>
                    <div style={{ fontSize: 11.5, color: "#ff6b35", fontFamily: "'JetBrains Mono', monospace", fontWeight: 600, marginTop: 2 }}>
                      {fmt(stk.price)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 280 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 24px", borderBottom: "1px solid #3a3631", gap: 12, flexWrap: "wrap" }}>
              <button
                onClick={() => setStep(1)}
                style={{
                  background: "#2c2825",
                  border: "1px solid #3a3631",
                  color: "#9a9388",
                  fontSize: 12,
                  padding: "7px 12px",
                  borderRadius: 6,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 12H5M12 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Đổi mẫu túi
              </button>
              <span style={{ fontSize: 12.5, color: "#9a9388" }}>{selectedBag?.name}</span>
            </div>
            <div
              ref={canvasWrapRef}
              style={{
                flex: 1,
                overflow: "auto",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 30,
                background: "#1c1a17",
              }}
            >
              <BagCanvas
                bag={selectedBag}
                placed={placed}
                selectedId={selectedId}
                setSelectedId={setSelectedId}
                updatePlaced={updatePlaced}
                removePlaced={removePlaced}
                bringToFront={bringToFront}
                size={canvasSize}
              />
            </div>
          </div>

          <div style={{ width: 280, minWidth: 240, background: "#252220", borderLeft: "1px solid #3a3631", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "18px 18px 10px", borderBottom: "1px solid #3a3631" }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Đơn thiết kế của bạn</h3>
            </div>
            <div className="ssb-scroll" style={{ flex: 1, overflowY: "auto", padding: 14 }}>
              {placed.length === 0 ? (
                <EmptyState text="Chưa có sticker nào. Bấm vào sticker bên trái để dán lên túi." small />
              ) : (
                placed.map((p) => (
                  <div key={p.uid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #3a3631" }}>
                    <img src={p.img} style={{ width: 34, height: 34, objectFit: "contain", background: "#fff", borderRadius: 5 }} />
                    <div style={{ flex: 1, fontSize: 12, color: "#9a9388" }}>{p.name}</div>
                    <div style={{ fontSize: 12, fontFamily: "'JetBrains Mono', monospace", color: "#ff6b35" }}>{fmt(p.price)}</div>
                    <button
                      onClick={() => removePlaced(p.uid)}
                      style={{ background: "none", border: "none", color: "#9a9388", cursor: "pointer", fontSize: 13, padding: "2px 4px" }}
                    >
                      ✕
                    </button>
                  </div>
                ))
              )}
            </div>
            <div style={{ padding: "16px 20px", borderTop: "1px solid #3a3631" }}>
              <TotalLine label={`Túi (${selectedBag?.name || ""})`} value={fmt(bagPrice)} />
              <TotalLine label={`Sticker (${placed.length} cái)`} value={fmt(subtotal)} />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 16,
                  fontWeight: 700,
                  fontFamily: "'Space Grotesk', sans-serif",
                  marginTop: 8,
                  paddingTop: 10,
                  borderTop: "1px solid #3a3631",
                }}
              >
                <span>Tổng cộng</span>
                <span style={{ color: "#ff6b35" }}>{fmt(grandTotal)}</span>
              </div>
              <button
                onClick={openCheckout}
                disabled={placed.length === 0}
                style={{
                  width: "100%",
                  padding: 11,
                  borderRadius: 8,
                  border: "none",
                  background: placed.length === 0 ? "#3a3631" : "#ff6b35",
                  color: placed.length === 0 ? "#9a9388" : "#1c1a17",
                  fontFamily: "'Space Grotesk', sans-serif",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: placed.length === 0 ? "not-allowed" : "pointer",
                  marginTop: 8,
                }}
              >
                Gửi đặt hàng cho shop
              </button>
              <button
                onClick={() => setPlaced([])}
                style={{
                  width: "100%",
                  padding: 11,
                  borderRadius: 8,
                  border: "1px solid #3a3631",
                  background: "#2c2825",
                  color: "#f5f0e8",
                  fontFamily: "'Space Grotesk', sans-serif",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  marginTop: 8,
                }}
              >
                Xoá hết sticker
              </button>
            </div>
          </div>
        </div>
      )}

      {showCheckout && (
        <CheckoutModal
          previewUrl={previewUrl}
          custName={custName}
          setCustName={setCustName}
          custPhone={custPhone}
          setCustPhone={setCustPhone}
          custNote={custNote}
          setCustNote={setCustNote}
          onClose={() => setShowCheckout(false)}
          onDownload={downloadDesign}
        />
      )}
    </div>
  );
}

function TotalLine({ label, value }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "#9a9388", marginBottom: 6 }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function StepRail({ step, hasPlaced }) {
  const dots = [
    { n: 1, label: "Chọn túi" },
    { n: 2, label: "Dán sticker" },
    { n: 3, label: "Đặt hàng" },
  ];
  const effectiveStep = step === 2 && hasPlaced ? 3 : step;
  return (
    <div
      style={{
        width: 80,
        minWidth: 80,
        background: "#252220",
        borderRight: "1px solid #3a3631",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "24px 0",
        gap: 10,
      }}
    >
      {dots.map((d, i) => (
        <div key={d.n} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          {i > 0 && <div style={{ width: 1.5, height: 12, background: "#3a3631", marginBottom: 4 }} />}
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 13,
              background: d.n === effectiveStep ? "#ff6b35" : d.n < effectiveStep ? "#7fb069" : "#2c2825",
              color: d.n <= effectiveStep ? "#1c1a17" : "#9a9388",
              border: "1.5px solid " + (d.n === effectiveStep ? "#ff6b35" : d.n < effectiveStep ? "#7fb069" : "#3a3631"),
            }}
          >
            {d.n}
          </div>
          <div style={{ fontSize: 9.5, color: "#9a9388", textAlign: "center", lineHeight: 1.3, maxWidth: 60 }}>{d.label}</div>
        </div>
      ))}
    </div>
  );
}

function EmptyState({ text, small }) {
  return (
    <div
      style={{
        textAlign: "center",
        padding: small ? "24px 10px" : "50px 20px",
        color: "#9a9388",
        fontSize: 13,
        border: "1.5px dashed #3a3631",
        borderRadius: 12,
      }}
    >
      {text}
    </div>
  );
}

function BagCanvas({ bag, placed, selectedId, setSelectedId, updatePlaced, removePlaced, bringToFront, size }) {
  const canvasRef = useRef(null);

  function onStickerPointerDown(e, p) {
    if (e.target.dataset.handle) return;
    e.preventDefault();
    setSelectedId(p.uid);
    bringToFront(p.uid);
    const startX = e.clientX,
      startY = e.clientY;
    const startLeft = p.left,
      startTop = p.top;
    function onMove(ev) {
      updatePlaced(p.uid, {
        left: startLeft + (ev.clientX - startX),
        top: startTop + (ev.clientY - startY),
      });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onResizeDown(e, p) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(p.uid);
    bringToFront(p.uid);
    const startX = e.clientX;
    const startW = p.w,
      startH = p.h;
    const ratio = startH / startW;
    function onMove(ev) {
      const newW = Math.max(24, startW + (ev.clientX - startX));
      updatePlaced(p.uid, { w: newW, h: newW * ratio });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onRotateDown(e, p) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(p.uid);
    bringToFront(p.uid);
    function onMove(ev) {
      const rect = canvasRef.current.getBoundingClientRect();
      const cx = rect.left + p.left + p.w / 2;
      const cy = rect.top + p.top + p.h / 2;
      const angle = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
      updatePlaced(p.uid, { rotation: angle });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <div
      ref={canvasRef}
      onPointerDown={(e) => {
        if (e.target === canvasRef.current) setSelectedId(null);
      }}
      style={{
        position: "relative",
        width: size.w,
        height: size.h,
        background: "#fff",
        boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
        flexShrink: 0,
      }}
    >
      <img
        src={bag?.img || DEFAULT_BAG_IMG}
        alt={bag?.name || "túi"}
        style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none", userSelect: "none" }}
        draggable={false}
      />
      {placed.map((p) => {
        const isSelected = p.uid === selectedId;
        return (
          <div
            key={p.uid}
            onPointerDown={(e) => onStickerPointerDown(e, p)}
            style={{
              position: "absolute",
              left: p.left,
              top: p.top,
              width: p.w,
              height: p.h,
              zIndex: p.z,
              cursor: "grab",
              touchAction: "none",
              filter: "drop-shadow(0 2px 5px rgba(0,0,0,0.25))",
              transform: `rotate(${p.rotation}deg)`,
              outline: isSelected ? "1.5px dashed #b6491f" : "none",
              outlineOffset: 3,
            }}
          >
            <img src={p.img} alt={p.name} style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none" }} draggable={false} />
            <div
              data-handle="rot"
              onPointerDown={(e) => onRotateDown(e, p)}
              style={{
                position: "absolute",
                top: -20,
                left: "50%",
                width: 13,
                height: 13,
                marginLeft: -6.5,
                background: "#ff6b35",
                borderRadius: "50%",
                cursor: "grab",
                border: "2px solid #1c1a17",
                opacity: isSelected ? 1 : 0,
              }}
            />
            <div
              data-handle="resize"
              onPointerDown={(e) => onResizeDown(e, p)}
              style={{
                position: "absolute",
                bottom: -5,
                right: -5,
                width: 13,
                height: 13,
                background: "#ff6b35",
                borderRadius: 3,
                cursor: "nwse-resize",
                border: "2px solid #1c1a17",
                opacity: isSelected ? 1 : 0,
              }}
            />
            <div
              data-handle="del"
              onPointerDown={(e) => {
                e.stopPropagation();
                removePlaced(p.uid);
              }}
              style={{
                position: "absolute",
                top: -20,
                right: -5,
                width: 17,
                height: 17,
                background: "#1c1a17",
                color: "#ff6b35",
                borderRadius: "50%",
                cursor: "pointer",
                opacity: isSelected ? 1 : 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 10,
                border: "1.5px solid #ff6b35",
              }}
            >
              ✕
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CheckoutModal({ previewUrl, custName, setCustName, custPhone, setCustPhone, custNote, setCustNote, onClose, onDownload }) {
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 200,
        padding: 20,
      }}
    >
      <div style={{ background: "#252220", border: "1px solid #3a3631", borderRadius: 14, padding: 26, maxWidth: 420, width: "100%", maxHeight: "88vh", overflowY: "auto", position: "relative" }}>
        <button
          onClick={onClose}
          style={{ position: "absolute", top: 14, right: 18, background: "none", border: "none", color: "#9a9388", fontSize: 18, cursor: "pointer" }}
        >
          ✕
        </button>
        <h3 style={{ fontSize: 17, marginBottom: 4, fontFamily: "'Space Grotesk', sans-serif" }}>Gửi thiết kế cho shop</h3>
        <p style={{ fontSize: 12.5, color: "#9a9388", marginBottom: 18 }}>Điền thông tin để shop liên hệ xác nhận và lên đơn cho bạn.</p>
        {previewUrl && <img src={previewUrl} alt="Ảnh thiết kế túi" style={{ width: "100%", borderRadius: 8, marginBottom: 16, border: "1px solid #3a3631" }} />}
        <FormField label="Họ tên">
          <input type="text" value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Tên của bạn" style={inputStyle} />
        </FormField>
        <FormField label="Số điện thoại / Zalo">
          <input type="text" value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="VD: 090xxxxxxx" style={inputStyle} />
        </FormField>
        <FormField label="Ghi chú thêm (tuỳ chọn)">
          <textarea value={custNote} onChange={(e) => setCustNote(e.target.value)} placeholder="VD: Giao trong tuần này, gói quà..." style={{ ...inputStyle, minHeight: 60, resize: "vertical" }} />
        </FormField>
        <button
          onClick={onDownload}
          style={{
            width: "100%",
            padding: 11,
            borderRadius: 8,
            border: "none",
            background: "#ff6b35",
            color: "#1c1a17",
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 13.5,
            fontWeight: 600,
            cursor: "pointer",
            marginTop: 6,
          }}
        >
          Tải ảnh thiết kế
        </button>
        <p style={{ fontSize: 11.5, color: "#9a9388", marginTop: 10, lineHeight: 1.6 }}>
          Tải ảnh thiết kế về rồi gửi cho shop qua Zalo/Facebook kèm thông tin trên.
        </p>
      </div>
    </div>
  );
}

const inputStyle = {
  width: "100%",
  background: "#2c2825",
  border: "1px solid #3a3631",
  color: "#f5f0e8",
  padding: "9px 11px",
  borderRadius: 7,
  fontSize: 13,
  fontFamily: "'Inter', sans-serif",
  outline: "none",
};

function FormField({ label, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: "block", fontSize: 12, color: "#9a9388", marginBottom: 6 }}>{label}</label>
      {children}
    </div>
  );
}

function AdminPanel({ bags, stickers, addBag, removeBag, addSticker, removeSticker }) {
  return (
    <div style={{ padding: "28px 32px", maxWidth: 1000, margin: "0 auto" }}>
      <BagAdminSection bags={bags} addBag={addBag} removeBag={removeBag} />
      <StickerAdminSection stickers={stickers} addSticker={addSticker} removeSticker={removeSticker} />
    </div>
  );
}

function AdminSectionShell({ title, subtitle, children }) {
  return (
    <div style={{ background: "#252220", border: "1px solid #3a3631", borderRadius: 14, padding: 22, marginBottom: 22 }}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, fontFamily: "'Space Grotesk', sans-serif" }}>{title}</h2>
        <p style={{ fontSize: 12, color: "#9a9388", marginTop: 3 }}>{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

function BagAdminSection({ bags, addBag, removeBag }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [pendingImg, setPendingImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  async function handleFile(file) {
    if (!file) return;
    setBusy(true);
    try {
      const img = await loadImageFromFile(file);
      setPendingImg(encodeBagImage(img));
    } catch (e) {
      alert("Không đọc được ảnh, thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddBag() {
    const priceNum = parseInt(price, 10);
    if (!name.trim() || !pendingImg || isNaN(priceNum)) {
      alert("Vui lòng nhập tên túi, giá, và chọn ảnh túi.");
      return;
    }
    await addBag({ id: uid(), name: name.trim(), price: priceNum, img: pendingImg });
    setName("");
    setPrice("");
    setPendingImg(null);
  }

  async function handleRemoveBag(id) {
    await removeBag(id);
  }

  return (
    <AdminSectionShell title="Mẫu túi" subtitle="Thêm các loại túi mà khách có thể chọn để thiết kế lên">
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
        <AdminField label="Tên túi">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Túi tote vải trắng" style={adminInputStyle} />
        </AdminField>
        <AdminField label="Giá túi (đ)">
          <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="VD: 45000" style={adminInputStyle} />
        </AdminField>
        <div style={{ gridColumn: "1/-1" }}>
          <AdminField label="Ảnh túi">
            <FileDrop pendingImg={pendingImg} onClick={() => fileRef.current?.click()} busy={busy} placeholder="Bấm để chọn ảnh túi" />
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => handleFile(e.target.files[0])} />
          </AdminField>
        </div>
      </div>
      <AdminButton onClick={handleAddBag}>Thêm mẫu túi</AdminButton>

      <AdminTable
        headers={["Ảnh", "Tên túi", "Giá", ""]}
        rows={bags.map((bag) => [
          <img key="img" src={bag.img} style={tableImgStyle} />,
          bag.name,
          fmt(bag.price),
          <DelButton key="del" onClick={() => handleRemoveBag(bag.id)} />,
        ])}
      />
    </AdminSectionShell>
  );
}

function StickerAdminSection({ stickers, addSticker, removeSticker }) {
  const [name, setName] = useState("");
  const [tier, setTier] = useState("M");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [pendingImg, setPendingImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  async function handleFile(file) {
    if (!file) return;
    setBusy(true);
    try {
      const img = await loadImageFromFile(file);
      setPendingImg(processStickerImage(img));
    } catch (e) {
      alert("Không đọc được ảnh, thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSticker() {
    const priceNum = parseInt(price, 10);
    if (!name.trim() || !pendingImg || isNaN(priceNum)) {
      alert("Vui lòng nhập tên sticker, giá, và chọn ảnh sticker.");
      return;
    }
    await addSticker({
      id: uid(),
      name: name.trim(),
      tier,
      category: category.trim(),
      price: priceNum,
      img: pendingImg,
    });
    setName("");
    setPrice("");
    setCategory("");
    setPendingImg(null);
  }

  async function handleRemoveSticker(id) {
    await removeSticker(id);
  }

  return (
    <AdminSectionShell
      title="Thư viện sticker"
      subtitle="Thêm sticker mới về shop kèm phân loại giá. Ảnh nền phẳng sẽ tự tách nền."
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
        <AdminField label="Tên sticker">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Mèo cam vẫy tay" style={adminInputStyle} />
        </AdminField>
        <AdminField label="Phân loại giá">
          <select value={tier} onChange={(e) => setTier(e.target.value)} style={adminInputStyle}>
            <option value="S">Nhỏ (S)</option>
            <option value="M">Vừa (M)</option>
            <option value="L">Lớn (L)</option>
          </select>
        </AdminField>
        <AdminField label="Danh mục (tuỳ chọn)">
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="VD: Động vật, Chữ..." style={adminInputStyle} />
        </AdminField>
        <AdminField label="Giá (đ)">
          <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="VD: 5000" style={adminInputStyle} />
        </AdminField>
        <div style={{ gridColumn: "1/-1" }}>
          <AdminField label="Ảnh sticker (PNG nền trong suốt khuyến nghị)">
            <FileDrop pendingImg={pendingImg} onClick={() => fileRef.current?.click()} busy={busy} placeholder="Bấm để chọn ảnh sticker" />
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => handleFile(e.target.files[0])} />
          </AdminField>
        </div>
      </div>
      <AdminButton onClick={handleAddSticker}>Thêm sticker mới về</AdminButton>

      <AdminTable
        headers={["Ảnh", "Tên", "Danh mục", "Loại", "Giá", ""]}
        rows={stickers.map((stk) => [
          <img key="img" src={stk.img} style={tableImgStyle} />,
          stk.name,
          stk.category || "Khác",
          <TierPill key="tier" tier={stk.tier} />,
          fmt(stk.price),
          <DelButton key="del" onClick={() => handleRemoveSticker(stk.id)} />,
        ])}
      />
    </AdminSectionShell>
  );
}

function TierPill({ tier }) {
  const c = TIER_COLOR[tier] || TIER_COLOR.M;
  return (
    <span style={{ fontSize: 10, fontFamily: "'JetBrains Mono', monospace", padding: "3px 7px", borderRadius: 5, fontWeight: 600, background: c.bg, color: c.text }}>
      {tier}
    </span>
  );
}

function FileDrop({ pendingImg, onClick, busy, placeholder }) {
  return (
    <div
      onClick={onClick}
      style={{
        border: "1.5px dashed #3a3631",
        borderRadius: 8,
        padding: pendingImg ? 8 : 16,
        textAlign: "center",
        cursor: "pointer",
        fontSize: 12,
        color: "#9a9388",
      }}
    >
      {busy ? "Đang xử lý ảnh…" : pendingImg ? <img src={pendingImg} style={{ maxHeight: 80, objectFit: "contain" }} /> : placeholder}
    </div>
  );
}

function AdminField({ label, children }) {
  return (
    <div>
      <label
        style={{
          display: "block",
          fontSize: 11.5,
          color: "#9a9388",
          marginBottom: 5,
          fontFamily: "'JetBrains Mono', monospace",
          letterSpacing: "0.02em",
        }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

const adminInputStyle = {
  width: "100%",
  background: "#2c2825",
  border: "1px solid #3a3631",
  color: "#f5f0e8",
  padding: "9px 11px",
  borderRadius: 7,
  fontSize: 13,
  fontFamily: "'Inter', sans-serif",
  outline: "none",
};

function AdminButton({ onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        maxWidth: 220,
        padding: "10px 16px",
        borderRadius: 8,
        border: "none",
        background: "#ff6b35",
        color: "#1c1a17",
        fontFamily: "'Space Grotesk', sans-serif",
        fontSize: 13.5,
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

function DelButton({ onClick }) {
  return (
    <button onClick={onClick} style={{ background: "none", border: "none", color: "#9a9388", cursor: "pointer", fontSize: 13 }}>
      ✕
    </button>
  );
}

const tableImgStyle = { width: 36, height: 36, objectFit: "contain", background: "#fff", borderRadius: 5 };

function AdminTable({ headers, rows }) {
  if (rows.length === 0) {
    return <p style={{ fontSize: 12.5, color: "#9a9388", marginTop: 14 }}>Chưa có dữ liệu nào.</p>;
  }
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, marginTop: 18 }}>
      <thead>
        <tr>
          {headers.map((h, i) => (
            <th
              key={i}
              style={{
                textAlign: "left",
                padding: "8px 10px",
                color: "#9a9388",
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 10.5,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                borderBottom: "1px solid #3a3631",
              }}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>
            {cells.map((cell, j) => (
              <td key={j} style={{ padding: "8px 10px", borderBottom: "1px solid #3a3631", verticalAlign: "middle" }}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
