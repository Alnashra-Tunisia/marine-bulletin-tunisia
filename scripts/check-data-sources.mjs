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
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?${common}&cell_selection=sea&hourly=temperature_2m,surface_pressure,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation_probability`;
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
    for (const field of ["temperature_2m","surface_pressure","wind_speed_10m","wind_gusts_10m","wind_direction_10m","precipitation_probability"]) {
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

/*
 * Sfax wind-model diagnostic: compare the same sea grid preference and
 * identical local hourly timestamps across the blended forecast and
 * individually selected global models. This is diagnostic only; it does
 * not change the application data source.
 */
{
  const lat = 34.74, lon = 10.78;
  const models = ["best_match", "icon_seamless", "ncep_gfs_seamless", "ecmwf_ifs025"];
  const results = [];
  for (const model of models) {
    const url = "https://api.open-meteo.com/v1/forecast"
      + "?latitude=" + lat + "&longitude=" + lon
      + "&hourly=wind_speed_10m,wind_gusts_10m"
      + "&forecast_days=1&timezone=Africa%2FTunis"
      + "&wind_speed_unit=kmh&cell_selection=sea&models=" + encodeURIComponent(model);
    try {
      const response = await fetchWithRetry(url);
      const data = await response.json();
      const h = data.hourly;
      if (!h?.time?.length || !Array.isArray(h.wind_speed_10m)) throw new Error(data.reason || "hourly wind data missing");
      results.push({model, data, hourly:h});
      process.stdout.write("Sfax model OK | " + model + " | grid " + data.latitude + "," + data.longitude + " | elevation " + data.elevation + "m\\n");
    } catch (error) {
      process.stdout.write("Sfax model ERROR | " + model + " | " + error.message + "\\n");
    }
    await sleep(1200);
  }
  if (results.length) {
    const base = results[0].hourly.time;
    const now = Date.now();
    let index = 0, best = Infinity;
    for (let i=0;i<base.length;i++) {
      const delta = Math.abs(new Date(base[i]).getTime()-now);
      if (delta<best) {best=delta;index=i;}
    }
    process.stdout.write("Sfax same-hour wind comparison (km/h), local time\\n");
    for (let i=Math.max(0,index-1);i<Math.min(base.length,index+5);i++) {
      const cells = results.map(r => {
        const j=r.hourly.time.indexOf(base[i]);
        if (j<0) return r.model+"=n/a";
        const w=r.hourly.wind_speed_10m[j];
        const g=Array.isArray(r.hourly.wind_gusts_10m)?r.hourly.wind_gusts_10m[j]:null;
        return r.model+"="+(w==null?"n/a":Number(w).toFixed(1))+" (gust "+(g==null?"n/a":Number(g).toFixed(1))+")";
      });
      process.stdout.write(base[i]+" | "+cells.join(" | ")+"\\n");
    }
  }
}

process.stdout.write(`النتيجة: ${zones.length-failed}/${zones.length} مناطق اجتازت فحص البيانات\\n`);
if (failed) process.exitCode = 1;
