const zones = [
  ["طبرقة – عين دراهم",36.96,8.76],
  ["بنزرت – الساحل الشمالي",37.28,9.87],
  ["تونس – خليج تونس",36.88,10.35],
  ["نابل – الوطن القبلي",36.47,10.82],
  ["سوسة – الساحل الأوسط",35.85,10.65],
  ["المنستير – الساحل الشرقي",35.78,10.83],
  ["المهدية – الساحل الجنوبي الشرقي",35.50,11.07],
  ["صفاقس – خليج قابس الشمالي",34.74,10.78],
  ["المحرس – الساحل",34.50,10.55],
  ["قرقنة – الجزر",34.70,11.18],
  ["قابس – خليج قابس",33.88,10.12],
  ["جرجيس – الجنوب الشرقي",33.50,11.12]
];

const finite = value => typeof value === "number" && Number.isFinite(value);
let failed = 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 60000)
          : Math.min(attempt * 10000, 50000);
        throw Object.assign(new Error(`HTTP ${response.status}`), { retryDelay: delay });
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < 5) await sleep(error.retryDelay || attempt * 3000);
    }
  }
  throw lastError;
}

for (const [name, lat, lon] of zones) {
  const common = `latitude=${lat}&longitude=${lon}&forecast_days=7&timezone=Africa%2FTunis`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?${common}&hourly=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m`;
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?${common}&cell_selection=sea&hourly=wave_height,wave_period,wave_direction`;
  try {
    // Keep requests sequential to avoid bursts against the free public API.
    const weatherResponse = await fetchWithRetry(weatherUrl);
    const weather = await weatherResponse.json();
    await sleep(1200);
    const marineResponse = await fetchWithRetry(marineUrl);
    const marine = await marineResponse.json();
    const w = weather.hourly, m = marine.hourly;
    if (!w?.time?.length || !m?.time?.length) throw new Error("مصفوفات الساعات غير موجودة");
    for (const field of ["temperature_2m","surface_pressure","wind_speed_10m","wind_direction_10m"]) {
      if (!Array.isArray(w[field]) || w[field].length !== w.time.length || !w[field].some(finite)) throw new Error(`بيانات غير مكتملة أو بلا قيم صالحة: ${field}`);
    }
    for (const field of ["wave_height","wave_period","wave_direction"]) {
      if (!Array.isArray(m[field]) || m[field].length !== m.time.length || !m[field].some(finite)) throw new Error(`بيانات بحرية غير مكتملة أو بلا قيم صالحة: ${field}`);
    }
    const marineTimes = new Set(m.time);
    const overlap = w.time.filter(time => marineTimes.has(time)).length;
    if (overlap < 100) throw new Error(`تطابق الساعات قليل: ${overlap}`);
    process.stdout.write(`PASS | ${name} | طقس ${w.time.length} ساعة | بحر ${m.time.length} ساعة | متطابقة ${overlap}\\n`);
  } catch (error) {
    failed++;
    process.stdout.write(`FAIL | ${name} | ${error.message}\\n`);
  }
  await sleep(1200);
}
process.stdout.write(`النتيجة: ${zones.length-failed}/${zones.length} مناطق اجتازت فحص البيانات\\n`);
if (failed) process.exitCode = 1;

// Check the candidate astronomical-tide API for the four priority regions.
// This is validation only: no tide values are added to the public bulletin here.
const tideZones = [
  ["تونس",36.88,10.35],
  ["صفاقس",34.74,10.78],
  ["سوسة",35.85,10.65],
  ["قابس",33.88,10.12]
];
let tideFailed = 0;
for (const [name, lat, lon] of tideZones) {
  const url = `https://sunandmoon.com/api/v1/tides?lat=${lat}&lon=${lon}&tz=Africa%2FTunis&days=7&units=metric`;
  try {
    const response = await fetchWithRetry(url);
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("استجابة API ليست كائن JSON صالحاً");
    }
    if (data.error || data.errors) {
      throw new Error(JSON.stringify(data.error || data.errors).slice(0,300));
    }
    const keys = Object.keys(data);
    if (!keys.length) throw new Error("استجابة API فارغة");
    process.stdout.write(`TIDE-API PASS | ${name} | HTTP ${response.status} | keys: ${keys.join(",")} | sample: ${JSON.stringify(data).slice(0,1200)}\\n`);
  } catch (error) {
    tideFailed++;
    process.stdout.write(`TIDE-API FAIL | ${name} | ${error.message}\\n`);
  }
  await sleep(1500);
}
process.stdout.write(`نتيجة فحص API المد والجزر: ${tideZones.length-tideFailed}/${tideZones.length}\\n`);
if (tideFailed) process.exitCode = 1;
