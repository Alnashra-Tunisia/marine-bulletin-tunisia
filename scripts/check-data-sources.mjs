const zones = [
  ["طبرقة – عين دراهم",36.96,8.76],
  ["بنزرت – الساحل الشمالي",37.28,9.87],
  ["تونس – خليج تونس",36.88,10.35],
  ["نابل – الوطن القبلي",36.47,10.82],
  ["سوسة – الساحل الأوسط",35.85,10.65],
  ["المنستير – الساحل الشرقي",35.78,10.83],
  ["المهدية – الساحل الجنوبي الشرقي",35.50,11.07],
  ["صفاقس – خليج قابس الشمالي",34.74,10.78],
  ["قرقنة – الجزر",34.70,11.18],
  ["قابس – خليج قابس",33.88,10.12],
  ["جرجيس – الجنوب الشرقي",33.50,11.12]
];

const finite = value => typeof value === "number" && Number.isFinite(value);
let failed = 0;

async function fetchWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1500));
    }
  }
  throw lastError;
}

for (const [name, lat, lon] of zones) {
  const common = `latitude=${lat}&longitude=${lon}&forecast_days=7&timezone=Africa%2FTunis`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?${common}&hourly=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m`;
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?${common}&cell_selection=sea&hourly=wave_height,wave_period,wave_direction`;
  try {
    const responses = await Promise.all([
      fetchWithRetry(weatherUrl),
      fetchWithRetry(marineUrl)
    ]);
    const [weather, marine] = await Promise.all(responses.map(response => response.json()));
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
    process.stdout.write(`PASS | ${name} | طقس ${w.time.length} ساعة | بحر ${m.time.length} ساعة | متطابقة ${overlap}\n`);
  } catch (error) {
    failed++;
    process.stdout.write(`FAIL | ${name} | ${error.message}\n`);
  }
}
process.stdout.write(`النتيجة: ${zones.length-failed}/${zones.length} مناطق اجتازت فحص البيانات\n`);
if (failed) process.exitCode = 1;
