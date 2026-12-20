// ============================================================================
// CẤU HÌNH MẶC ĐỊNH: Dán URL Firebase Realtime Database của bạn vào đây
// Ví dụ: "https://air-quality-iot-default-rtdb.asia-southeast1.firebasedatabase.app"
// Hoặc bạn có thể bấm nút "Cấu hình Firebase" trực tiếp trên giao diện Web.
// ============================================================================
const DEFAULT_FIREBASE_URL = "https://phat-trien-iot-khong-khi-default-rtdb.asia-southeast1.firebasedatabase.app/";

const STORAGE_KEY_URL = "iot_air_firebase_url";
const STORAGE_KEY_AUTH = "iot_air_logged_in";

// Bộ nhớ dự phòng nếu trình duyệt hạn chế storage khi mở file://
let memLoggedIn = false;
let memFirebaseUrl = "";

function safeGetSession(key) {
  try { return sessionStorage.getItem(key); } catch (_) { return memLoggedIn ? "true" : null; }
}
function safeSetSession(key, val) {
  memLoggedIn = val === "true";
  try { sessionStorage.setItem(key, val); } catch (_) {}
}
function safeRemoveSession(key) {
  memLoggedIn = false;
  try { sessionStorage.removeItem(key); } catch (_) {}
}
function safeGetLocal(key) {
  try { return localStorage.getItem(key) || memFirebaseUrl; } catch (_) { return memFirebaseUrl; }
}
function safeSetLocal(key, val) {
  memFirebaseUrl = val;
  try { localStorage.setItem(key, val); } catch (_) {}
}
function safeRemoveLocal(key) {
  memFirebaseUrl = "";
  try { localStorage.removeItem(key); } catch (_) {}
}

// Trạng thái ứng dụng
let db = null;
let firebaseAppInstance = null;
let isDemoMode = true;
let demoInterval = null;
let soundEnabled = true;
let lastAlertBeepAt = 0;

let currentControl = {
  auto_mode: true,
  fan_state: false,
  pm25_threshold: 75,
  co2_threshold: 1000,
};

let currentRealtime = {
  temperature: 29.5,
  humidity: 68.0,
  pm25: 42,
  co2: 650,
  status_level: "GOOD",
};

let historyRecords = []; // Mảng chứa các bản ghi lịch sử đã chuẩn hóa

// Dữ liệu cho Demo Offline
let demoHistory = [
  {
    id: "-Demo01",
    temperature: 31.2,
    humidity: 65.0,
    pm25: 88,
    co2: 1120,
    alert_msg: "Vượt ngưỡng ô nhiễm không khí!",
    timestamp: formatDateTime(Date.now() - 180000),
  },
  {
    id: "-Demo02",
    temperature: 30.4,
    humidity: 66.5,
    pm25: 62,
    co2: 1080,
    alert_msg: "Khí CO2 vượt ngưỡng an toàn!",
    timestamp: formatDateTime(Date.now() - 90000),
  },
];

// ============================================================================
// 1. ĐĂNG NHẬP & KHỞI TẠO GIAO DIỆN
// ============================================================================
const loginScreen = document.getElementById("login-screen");
const dashboardScreen = document.getElementById("dashboard-screen");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");

function checkAuth() {
  const loggedIn = safeGetSession(STORAGE_KEY_AUTH) === "true";
  if (loggedIn) {
    showDashboard();
  } else {
    loginScreen.classList.remove("hidden");
    dashboardScreen.classList.add("hidden");
  }
}

loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const user = document.getElementById("username").value.trim();
  const pass = document.getElementById("password").value.trim();

  if (user === "admin" && pass === "123456") {
    loginError.classList.add("hidden");
    safeSetSession(STORAGE_KEY_AUTH, "true");
    showDashboard();
  } else {
    loginError.textContent = "Sai tên đăng nhập hoặc mật khẩu (Mặc định: admin / 123456)";
    loginError.classList.remove("hidden");
  }
});

document.getElementById("btn-logout").addEventListener("click", () => {
  safeRemoveSession(STORAGE_KEY_AUTH);
  stopDemoLoop();
  detachFirebaseListeners();
  checkAuth();
});

function showDashboard() {
  loginScreen.classList.add("hidden");
  dashboardScreen.classList.remove("hidden");
  initCharts();

  const savedUrl = safeGetLocal(STORAGE_KEY_URL) || DEFAULT_FIREBASE_URL;
  if (savedUrl && isValidFirebaseUrl(savedUrl)) {
    document.getElementById("firebase-url-input").value = savedUrl;
    connectFirebase(savedUrl);
  } else {
    startDemoMode();
  }
}

// ============================================================================
// 2. KHỞI TẠO BIỂU ĐỒ CHART.JS (20 MẪU GẦN NHẤT)
// ============================================================================
let airChart = null;
let envChart = null;

function initCharts() {
  if (airChart) airChart.destroy();
  if (envChart) envChart.destroy();

  const airCtx = document.getElementById("chart-air").getContext("2d");
  airChart = new Chart(airCtx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: "PM2.5 (µg/m³)",
          data: [],
          borderColor: "#ef4444",
          backgroundColor: "rgba(239, 68, 68, 0.12)",
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
          yAxisID: "y",
        },
        {
          label: "CO₂ (ppm)",
          data: [],
          borderColor: "#0284c7",
          backgroundColor: "rgba(2, 132, 199, 0.08)",
          borderWidth: 2.5,
          tension: 0.35,
          fill: false,
          yAxisID: "y1",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top", labels: { boxWidth: 12, font: { size: 12, weight: "600" } } },
      },
      scales: {
        x: { ticks: { maxRotation: 0, font: { size: 11 } }, grid: { display: false } },
        y: {
          type: "linear",
          position: "left",
          beginAtZero: true,
          title: { display: true, text: "PM2.5 (µg/m³)", font: { size: 11 } },
        },
        y1: {
          type: "linear",
          position: "right",
          beginAtZero: false,
          grid: { drawOnChartArea: false },
          title: { display: true, text: "CO₂ (ppm)", font: { size: 11 } },
        },
      },
    },
  });

  const envCtx = document.getElementById("chart-env").getContext("2d");
  envChart = new Chart(envCtx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: "Nhiệt độ (°C)",
          data: [],
          borderColor: "#f59e0b",
          backgroundColor: "rgba(245, 158, 11, 0.12)",
          borderWidth: 2.5,
          tension: 0.35,
          fill: false,
        },
        {
          label: "Độ ẩm (%)",
          data: [],
          borderColor: "#6366f1",
          backgroundColor: "rgba(99, 102, 241, 0.1)",
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top", labels: { boxWidth: 12, font: { size: 12, weight: "600" } } },
      },
      scales: {
        x: { ticks: { maxRotation: 0, font: { size: 11 } }, grid: { display: false } },
        y: { beginAtZero: true, max: 100 },
      },
    },
  });
}

function pushChartSample(pm25, co2, temp, hum) {
  if (!airChart || !envChart) return;
  const nowLabel = new Date().toLocaleTimeString("vi-VN", { hour12: false });

  airChart.data.labels.push(nowLabel);
  airChart.data.datasets[0].data.push(pm25);
  airChart.data.datasets[1].data.push(co2);
  if (airChart.data.labels.length > 20) {
    airChart.data.labels.shift();
    airChart.data.datasets[0].data.shift();
    airChart.data.datasets[1].data.shift();
  }
  airChart.update();

  envChart.data.labels.push(nowLabel);
  envChart.data.datasets[0].data.push(temp);
  envChart.data.datasets[1].data.push(hum);
  if (envChart.data.labels.length > 20) {
    envChart.data.labels.shift();
    envChart.data.datasets[0].data.shift();
    envChart.data.datasets[1].data.shift();
  }
  envChart.update();
}

// ============================================================================
// 3. KẾT NỐI FIREBASE REALTIME DATABASE & LẮNG NGHE ONVALUE
// ============================================================================
function isValidFirebaseUrl(url) {
  return /^https:\/\/.+\.(firebaseio\.com|firebasedatabase\.app)\/?$/i.test(url.trim());
}

function normalizeFirebaseUrl(url) {
  return url.trim().replace(/\/+$/, "");
}

function detachFirebaseListeners() {
  if (!db) return;
  try {
    db.ref("device_info").off();
    db.ref("realtime").off();
    db.ref("control").off();
    db.ref("history").off();
  } catch (e) {
    console.warn(e);
  }
}

function connectFirebase(rawUrl) {
  const url = normalizeFirebaseUrl(rawUrl);
  stopDemoLoop();
  detachFirebaseListeners();

  try {
    const appName = "AirQualityApp_" + btoa(url).slice(0, 12);
    const existing = firebase.apps.find((a) => a.name === appName);
    firebaseAppInstance = existing || firebase.initializeApp({ databaseURL: url }, appName);
    db = firebaseAppInstance.database();
    isDemoMode = false;

    const pill = document.getElementById("connection-mode-pill");
    pill.textContent = "Đã kết nối Firebase";
    pill.className = "px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200";
    document.getElementById("btn-demo-tick").classList.add("hidden");

    // 1. Lắng nghe /device_info
    db.ref("device_info").on("value", (snapshot) => {
      const info = snapshot.val();
      if (!info) return;
      renderDeviceInfo(info);
    });

    // 2. Lắng nghe /control trước hoặc song song để ngưỡng luôn đồng bộ
    db.ref("control").on("value", (snapshot) => {
      const ctrl = snapshot.val();
      if (!ctrl) return;
      currentControl = {
        auto_mode: ctrl.auto_mode !== undefined ? Boolean(ctrl.auto_mode) : true,
        fan_state: Boolean(ctrl.fan_state),
        pm25_threshold: Number(ctrl.pm25_threshold || 75),
        co2_threshold: Number(ctrl.co2_threshold || 1000),
      };
      renderControlUI(currentControl);
      renderRealtimeUI(currentRealtime, false); // Đánh giá lại màu thẻ khi đổi ngưỡng
    });

    // 3. Lắng nghe /realtime
    db.ref("realtime").on("value", (snapshot) => {
      const data = snapshot.val();
      if (!data) return;
      currentRealtime = {
        temperature: Number(data.temperature ?? 0),
        humidity: Number(data.humidity ?? 0),
        pm25: Number(data.pm25 ?? 0),
        co2: Number(data.co2 ?? 0),
        status_level: data.status_level || "GOOD",
      };
      renderRealtimeUI(currentRealtime, true);
    });

    // 4. Lắng nghe /history
    db.ref("history").on("value", (snapshot) => {
      const raw = snapshot.val();
      const list = [];
      if (raw && typeof raw === "object") {
        Object.entries(raw).forEach(([key, item]) => {
          if (!item || typeof item !== "object") return;
          list.push({
            id: key,
            temperature: Number(item.temperature ?? 0),
            humidity: Number(item.humidity ?? 0),
            pm25: Number(item.pm25 ?? 0),
            co2: Number(item.co2 ?? 0),
            alert_msg: item.alert_msg || "Vượt ngưỡng ô nhiễm không khí!",
            timestamp: formatTimestamp(item.timestamp),
          });
        });
      }
      historyRecords = list.reverse(); // Mới nhất lên đầu
      renderHistoryAndStats(historyRecords);
    });
  } catch (err) {
    console.error("Lỗi kết nối Firebase:", err);
    showConfigStatus("Không thể kết nối Firebase: " + err.message, true);
    startDemoMode();
  }
}

// ============================================================================
// 4. CHẾ ĐỘ DEMO OFFLINE (Chạy thử nghiệm khi chưa gắn link Firebase)
// ============================================================================
function startDemoMode() {
  stopDemoLoop();
  detachFirebaseListeners();
  isDemoMode = true;
  db = null;

  const pill = document.getElementById("connection-mode-pill");
  pill.textContent = "Chế độ Demo Offline";
  pill.className = "px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200";
  document.getElementById("btn-demo-tick").classList.remove("hidden");

  renderDeviceInfo({
    device_id: "ESP32_AIR_01",
    name: "Trạm giám sát Phòng Lab 01 (Demo)",
    location: "Khu A - VLUTE",
    status: "online",
  });
  renderControlUI(currentControl);
  historyRecords = [...demoHistory];
  renderHistoryAndStats(historyRecords);
  renderRealtimeUI(currentRealtime, true);

  demoInterval = setInterval(() => {
    const temp = Number((28 + Math.random() * 4).toFixed(1));
    const hum = Number((60 + Math.random() * 12).toFixed(1));
    const pm25 = Math.round(28 + Math.random() * 35);
    const co2 = Math.round(520 + Math.random() * 260);
    updateDemoSample(temp, hum, pm25, co2);
  }, 2500);
}

function stopDemoLoop() {
  if (demoInterval) {
    clearInterval(demoInterval);
    demoInterval = null;
  }
}

function updateDemoSample(temp, hum, pm25, co2) {
  const isDanger = pm25 > currentControl.pm25_threshold || co2 > currentControl.co2_threshold;
  if (currentControl.auto_mode) {
    currentControl.fan_state = isDanger;
    renderControlUI(currentControl);
  }
  currentRealtime = {
    temperature: temp,
    humidity: hum,
    pm25,
    co2,
    status_level: isDanger ? "DANGER" : "GOOD",
  };
  renderRealtimeUI(currentRealtime, true);

  if (isDanger) {
    historyRecords.unshift({
      id: "-Demo" + Date.now(),
      temperature: temp,
      humidity: hum,
      pm25,
      co2,
      alert_msg: "Vượt ngưỡng ô nhiễm không khí!",
      timestamp: formatDateTime(Date.now()),
    });
    renderHistoryAndStats(historyRecords);
  }
}

document.getElementById("btn-demo-tick").addEventListener("click", () => {
  if (!isDemoMode) return;
  const highPm = Math.max(currentControl.pm25_threshold + 25, 95);
  const highCo2 = Math.max(currentControl.co2_threshold + 250, 1280);
  updateDemoSample(32.4, 63.0, highPm, highCo2);
});

// ============================================================================
// 5. CẬP NHẬT GIAO DIỆN & CẢNH BÁO TỰ ĐỘNG (XANH / VÀNG / ĐỎ)
// ============================================================================
function renderDeviceInfo(info) {
  document.getElementById("device-name").textContent = info.name || "Trạm giám sát Phòng Lab 01";
  document.getElementById("device-id").textContent = info.device_id || "ESP32_AIR_01";
  document.getElementById("device-location").textContent = info.location || "Khu A - VLUTE";

  const isOnline = String(info.status || "online").toLowerCase() === "online";
  const dot = document.getElementById("status-dot");
  const txt = document.getElementById("device-status-text");
  dot.className = isOnline
    ? "w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"
    : "w-2.5 h-2.5 rounded-full bg-slate-400";
  txt.textContent = isOnline ? "Online" : "Offline";
  txt.className = isOnline ? "text-emerald-600" : "text-slate-500";
}

function setCardTheme(cardId, badgeId, level, labelText) {
  const card = document.getElementById(cardId);
  const badge = document.getElementById(badgeId);

  const themes = {
    good: {
      card: "metric-card rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-5 shadow-xs",
      badge: "px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700",
    },
    warn: {
      card: "metric-card rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-5 shadow-xs",
      badge: "px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800",
    },
    danger: {
      card: "metric-card rounded-2xl border-2 border-red-400 bg-red-50 p-5 shadow-sm",
      badge: "px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-600 text-white",
    },
  };

  card.className = themes[level].card;
  badge.className = themes[level].badge;
  badge.textContent = labelText;
}

function renderRealtimeUI(data, shouldPushChart = true) {
  const { temperature, humidity, pm25, co2 } = data;
  const pmThresh = currentControl.pm25_threshold;
  const co2Thresh = currentControl.co2_threshold;

  document.getElementById("val-pm25").textContent = pm25;
  document.getElementById("val-co2").textContent = co2;
  document.getElementById("val-temp").textContent = Number(temperature).toFixed(1);
  document.getElementById("val-hum").textContent = Number(humidity).toFixed(1);
  document.getElementById("last-update-time").textContent = formatDateTime(Date.now());

  // Đánh giá PM2.5 theo tài liệu: Tốt <= 50, Trung bình 51..threshold, Nguy hại > threshold
  let pmLevel = "good";
  let pmText = "Tốt";
  if (pm25 > pmThresh) {
    pmLevel = "danger";
    pmText = "Nguy hại";
  } else if (pm25 > 50) {
    pmLevel = "warn";
    pmText = "Trung bình";
  }
  setCardTheme("card-pm25", "badge-pm25", pmLevel, pmText);

  // Đánh giá CO2 theo tài liệu: Tốt <= 800, Trung bình 801..threshold, Nguy hại > threshold
  let co2Level = "good";
  let co2Text = "Tốt";
  if (co2 > co2Thresh) {
    co2Level = "danger";
    co2Text = "Nguy hại";
  } else if (co2 > 800) {
    co2Level = "warn";
    co2Text = "Trung bình";
  }
  setCardTheme("card-co2", "badge-co2", co2Level, co2Text);

  // Banner cảnh báo & âm thanh khi vượt ngưỡng
  const isDanger = pm25 > pmThresh || co2 > co2Thresh;
  const alertBanner = document.getElementById("alert-banner");
  const statusLbl = document.getElementById("overall-status-level");

  if (isDanger) {
    const reasons = [];
    if (pm25 > pmThresh) reasons.push(`PM2.5 đạt ${pm25} µg/m³ (ngưỡng ${pmThresh})`);
    if (co2 > co2Thresh) reasons.push(`CO₂ đạt ${co2} ppm (ngưỡng ${co2Thresh})`);
    document.getElementById("alert-banner-msg").textContent =
      `Phát hiện ${reasons.join(" và ")}. ${currentControl.auto_mode ? "Chế độ Tự động đang bật quạt lọc!" : "Đang ở chế độ Thủ công."}`;
    document.getElementById("alert-time").textContent = new Date().toLocaleTimeString("vi-VN", { hour12: false });
    alertBanner.classList.remove("hidden");
    statusLbl.textContent = "DANGER (Ô NHIỄM)";
    statusLbl.className = "text-red-600 font-bold";
    playAlertBeepIfNeeded();
  } else {
    alertBanner.classList.add("hidden");
    const isWarn = pmLevel === "warn" || co2Level === "warn";
    statusLbl.textContent = isWarn ? "MODERATE (TRUNG BÌNH)" : "GOOD (AN TOÀN)";
    statusLbl.className = isWarn ? "text-amber-600 font-bold" : "text-emerald-700 font-bold";
  }

  if (shouldPushChart) {
    pushChartSample(pm25, co2, temperature, humidity);
  }
}

// ============================================================================
// 6. BẢNG ĐIỀU KHIỂN 2 CHIỀU (/control)
// ============================================================================
const toggleAuto = document.getElementById("toggle-auto");
const toggleFan = document.getElementById("toggle-fan");
const inputPmThresh = document.getElementById("input-pm25-thresh");
const inputCo2Thresh = document.getElementById("input-co2-thresh");

function renderControlUI(ctrl) {
  toggleAuto.checked = ctrl.auto_mode;
  toggleFan.checked = ctrl.fan_state;
  document.getElementById("lbl-pm25-thresh").textContent = ctrl.pm25_threshold;
  document.getElementById("lbl-co2-thresh").textContent = ctrl.co2_threshold;

  // Chỉ cập nhật ô input nếu người dùng không đang gõ vào đó
  if (document.activeElement !== inputPmThresh) inputPmThresh.value = ctrl.pm25_threshold;
  if (document.activeElement !== inputCo2Thresh) inputCo2Thresh.value = ctrl.co2_threshold;

  document.getElementById("fan-mode-hint").textContent = ctrl.auto_mode
    ? "Đang tự động theo cảm biến (gạt để chuyển sang Thủ công)"
    : "Chế độ Thủ công (Manual) — Bật/tắt trực tiếp từ Web";

  const fanText = document.getElementById("overall-fan-text");
  fanText.textContent = ctrl.fan_state ? "Đang BẬT" : "Đang TẮT";
  fanText.className = ctrl.fan_state ? "text-sky-700 font-bold" : "text-slate-600 font-bold";
}

function pushControlUpdate(patchObj, message) {
  Object.assign(currentControl, patchObj);
  renderControlUI(currentControl);
  renderRealtimeUI(currentRealtime, false);

  if (!isDemoMode && db) {
    db.ref("control")
      .update(patchObj)
      .then(() => showControlFeedback(message))
      .catch((err) => showControlFeedback("Lỗi cập nhật Firebase: " + err.message, true));
  } else {
    showControlFeedback(message + " (Demo)");
  }
}

toggleAuto.addEventListener("change", () => {
  const auto = toggleAuto.checked;
  const patch = { auto_mode: auto };
  if (auto) {
    const isDanger =
      currentRealtime.pm25 > currentControl.pm25_threshold ||
      currentRealtime.co2 > currentControl.co2_threshold;
    patch.fan_state = isDanger;
  }
  pushControlUpdate(patch, auto ? "Đã bật chế độ Tự động (Auto)" : "Đã chuyển sang chế độ Thủ công");
});

toggleFan.addEventListener("change", () => {
  const fan = toggleFan.checked;
  // Khi điều khiển quạt thủ công từ Web, tự động tắt auto_mode để ESP32 nhận lệnh thủ công
  pushControlUpdate(
    { auto_mode: false, fan_state: fan },
    fan ? "Đã gửi lệnh BẬT quạt xuống ESP32" : "Đã gửi lệnh TẮT quạt xuống ESP32"
  );
});

document.getElementById("btn-save-threshold").addEventListener("click", () => {
  const pmThresh = Math.max(10, Math.min(500, Number(inputPmThresh.value) || 75));
  const co2Thresh = Math.max(400, Math.min(5000, Number(inputCo2Thresh.value) || 1000));
  inputPmThresh.value = pmThresh;
  inputCo2Thresh.value = co2Thresh;

  const patch = { pm25_threshold: pmThresh, co2_threshold: co2Thresh };
  if (currentControl.auto_mode) {
    patch.fan_state = currentRealtime.pm25 > pmThresh || currentRealtime.co2 > co2Thresh;
  }
  pushControlUpdate(patch, `Đã lưu ngưỡng PM2.5=${pmThresh}, CO₂=${co2Thresh}`);
});

function showControlFeedback(msg, isError = false) {
  const el = document.getElementById("control-feedback");
  el.textContent = msg;
  el.className = isError
    ? "text-xs text-center font-medium text-red-600"
    : "text-xs text-center font-medium text-emerald-600";
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 3000);
}

// ============================================================================
// 7. THỐNG KÊ MIN/MAX/AVG & BẢNG LỊCH SỬ & XUẤT EXCEL (.CSV)
// ============================================================================
function calcStats(arr, decimals = 0) {
  if (!arr.length) return { min: "--", avg: "--", max: "--" };
  const min = Math.min(...arr);
  const max = Math.max(...arr);
  const avg = arr.reduce((sum, v) => sum + v, 0) / arr.length;
  return {
    min: min.toFixed(decimals),
    avg: avg.toFixed(decimals === 0 ? 1 : decimals),
    max: max.toFixed(decimals),
  };
}

function renderHistoryAndStats(records) {
  document.getElementById("history-count").textContent = records.length;

  const pmStats = calcStats(records.map((r) => r.pm25), 0);
  const co2Stats = calcStats(records.map((r) => r.co2), 0);
  const tempStats = calcStats(records.map((r) => r.temperature), 1);
  const humStats = calcStats(records.map((r) => r.humidity), 1);

  document.getElementById("stat-pm25-min").textContent = pmStats.min;
  document.getElementById("stat-pm25-avg").textContent = pmStats.avg;
  document.getElementById("stat-pm25-max").textContent = pmStats.max;

  document.getElementById("stat-co2-min").textContent = co2Stats.min;
  document.getElementById("stat-co2-avg").textContent = co2Stats.avg;
  document.getElementById("stat-co2-max").textContent = co2Stats.max;

  document.getElementById("stat-temp-min").textContent = tempStats.min;
  document.getElementById("stat-temp-avg").textContent = tempStats.avg;
  document.getElementById("stat-temp-max").textContent = tempStats.max;

  document.getElementById("stat-hum-min").textContent = humStats.min;
  document.getElementById("stat-hum-avg").textContent = humStats.avg;
  document.getElementById("stat-hum-max").textContent = humStats.max;

  const tbody = document.getElementById("history-table-body");
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400">Chưa có bản ghi vượt ngưỡng nào</td></tr>';
    return;
  }

  tbody.innerHTML = records
    .slice(0, 100)
    .map(
      (r) => `
      <tr class="hover:bg-slate-50">
        <td class="py-2 px-3 font-mono text-xs text-slate-600 whitespace-nowrap">${escapeHtml(r.timestamp)}</td>
        <td class="py-2 px-3 text-right font-mono font-semibold text-red-600">${r.pm25}</td>
        <td class="py-2 px-3 text-right font-mono font-semibold text-sky-700">${r.co2}</td>
        <td class="py-2 px-3 text-right font-mono">${r.temperature.toFixed(1)}°C</td>
        <td class="py-2 px-3 text-right font-mono">${r.humidity.toFixed(1)}%</td>
        <td class="py-2 px-3 text-red-700">${escapeHtml(r.alert_msg)}</td>
      </tr>`
    )
    .join("");
}

document.getElementById("btn-export-csv").addEventListener("click", () => {
  if (!historyRecords.length) {
    alert("Chưa có dữ liệu lịch sử để xuất Excel!");
    return;
  }
  const headers = ["Thời gian", "PM2.5 (µg/m³)", "CO2 (ppm)", "Nhiệt độ (°C)", "Độ ẩm (%)", "Nội dung cảnh báo"];
  const rows = historyRecords.map((r) => [
    `"${r.timestamp}"`,
    r.pm25,
    r.co2,
    r.temperature.toFixed(1),
    r.humidity.toFixed(1),
    `"${String(r.alert_msg).replace(/"/g, '""')}"`,
  ]);

  // Thêm \uFEFF (UTF-8 BOM) để Excel hiển thị đúng tiếng Việt có dấu
  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `Bao_Cao_Chat_Luong_Khong_Khi_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
});

document.getElementById("btn-clear-history").addEventListener("click", () => {
  if (!confirm("Bạn có chắc muốn xóa toàn bộ nhật ký vượt ngưỡng không?")) return;
  if (!isDemoMode && db) {
    db.ref("history").remove();
  } else {
    historyRecords = [];
    renderHistoryAndStats(historyRecords);
  }
});

// ============================================================================
// 8. MODAL CẤU HÌNH FIREBASE & KHỞI TẠO DỮ LIỆU MẪU
// ============================================================================
const configModal = document.getElementById("config-modal");
const firebaseUrlInput = document.getElementById("firebase-url-input");
const configStatusMsg = document.getElementById("config-status-msg");

document.getElementById("btn-open-config").addEventListener("click", () => {
  firebaseUrlInput.value = safeGetLocal(STORAGE_KEY_URL) || DEFAULT_FIREBASE_URL || "";
  configStatusMsg.classList.add("hidden");
  configModal.classList.remove("hidden");
});

document.getElementById("btn-close-config").addEventListener("click", () => {
  configModal.classList.add("hidden");
});

document.getElementById("btn-save-config").addEventListener("click", () => {
  const url = normalizeFirebaseUrl(firebaseUrlInput.value);
  if (!isValidFirebaseUrl(url)) {
    showConfigStatus("URL không hợp lệ! Ví dụ đúng: https://air-quality-iot-default-rtdb.asia-southeast1.firebasedatabase.app", true);
    return;
  }
  safeSetLocal(STORAGE_KEY_URL, url);
  connectFirebase(url);
  configModal.classList.add("hidden");
});

document.getElementById("btn-use-demo").addEventListener("click", () => {
  safeRemoveLocal(STORAGE_KEY_URL);
  startDemoMode();
  configModal.classList.add("hidden");
});

document.getElementById("btn-seed-firebase").addEventListener("click", async () => {
  const url = normalizeFirebaseUrl(firebaseUrlInput.value);
  if (!isValidFirebaseUrl(url)) {
    showConfigStatus("Hãy nhập đúng đường dẫn Firebase URL trước khi nạp dữ liệu mẫu!", true);
    return;
  }
  try {
    const samplePayload = {
      device_info: {
        device_id: "ESP32_AIR_01",
        name: "Trạm giám sát Phòng Lab 01",
        location: "Khu A - VLUTE",
        status: "online",
      },
      realtime: {
        temperature: 29.5,
        humidity: 68.0,
        pm25: 42,
        co2: 650,
        status_level: "GOOD",
      },
      control: {
        fan_state: false,
        auto_mode: true,
        pm25_threshold: 75,
        co2_threshold: 1000,
      },
      history: {
        "-InitSample01": {
          temperature: 31.2,
          humidity: 65.0,
          pm25: 88,
          co2: 1120,
          alert_msg: "Cảnh báo ô nhiễm vượt ngưỡng!",
          timestamp: formatDateTime(Date.now()),
        },
      },
    };

    const res = await fetch(`${url}/.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(samplePayload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showConfigStatus("Đã nạp cấu trúc 4 nhánh lên Firebase thành công! Hãy bấm Lưu & Kết nối.", false);
  } catch (err) {
    showConfigStatus("Lỗi nạp dữ liệu (kiểm tra lại Test Mode trên Firebase): " + err.message, true);
  }
});

function showConfigStatus(msg, isError) {
  configStatusMsg.textContent = msg;
  configStatusMsg.className = isError
    ? "text-xs font-medium px-3 py-2 rounded-lg bg-red-50 text-red-700 border border-red-200"
    : "text-xs font-medium px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200";
  configStatusMsg.classList.remove("hidden");
}

// ============================================================================
// 9. TIỆN ÍCH PHỤ TRỢ (ÂM THANH WEB AUDIO API, ĐỊNH DẠNG NGÀY GIỜ)
// ============================================================================
document.getElementById("btn-sound").addEventListener("click", (e) => {
  soundEnabled = !soundEnabled;
  e.target.textContent = soundEnabled ? "🔊 Âm thanh: Bật" : "🔇 Âm thanh: Tắt";
});

function playAlertBeepIfNeeded() {
  if (!soundEnabled) return;
  const now = Date.now();
  if (now - lastAlertBeepAt < 6000) return;
  lastAlertBeepAt = now;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (_) {}
}

function formatDateTime(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatTimestamp(ts) {
  if (!ts) return formatDateTime(Date.now());
  if (typeof ts === "number") return formatDateTime(ts);
  return String(ts);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Khởi động
checkAuth();
