const zones = [
  ["تونس",36.88,10.35],
  ["صفاقس",34.74,10.78],
  ["سوسة",35.85,10.65],
  ["قابس",33.88,10.12]
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const finite = value => typeof value === "number" && Number.isFinite(value);

async function fetchTides(url) {
  let lastError;
  for (let attempt=1; attempt<=4; attempt++) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(25000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError=error;
      if (attempt<4) await sleep(attempt*2500);
    }
  }
  throw lastError;
}

let failed=0;
for (const [name,lat,lon] of zones) {
  const url=`https://www.sunandmoon.com/api/v1/tides?lat=${lat}&lon=${lon}&tz=Africa%2FTunis&days=7&units=metric`;
  try {
    const data=await fetchTides(url);
    if (!data || typeof data!=="object" || Array.isArray(data)) throw new Error("استجابة JSON غير صالحة");
    if (data.error || data.errors) throw new Error(JSON.stringify(data.error || data.errors).slice(0,250));
    if (!data.station || !data.station.name || !data.station.source || !data.station.kind) throw new Error("معلومات مصدر المحطة/النموذج ناقصة");
    if (!data.datum || data.units!=="metric") throw new Error("وحدة القياس أو مرجع الارتفاع غير محدد");
    if (!finite(data.heightNow) || typeof data.rising!=="boolean") throw new Error("الارتفاع الحالي أو اتجاه التغير غير صالح");
    if (!data.nextHigh || !data.nextLow || !finite(data.nextHigh.height) || !finite(data.nextLow.height)) throw new Error("أقرب مد أو جزر غير مكتمل");
    if (!Array.isArray(data.days) || data.days.length<7) throw new Error("لم تصل توقعات الأيام السبعة");
    let eventCount=0;
    for (const day of data.days.slice(0,7)) {
      if (!day.date || !Array.isArray(day.tides)) throw new Error("بنية يوم التوقعات غير مكتملة");
      for (const event of day.tides) {
        if (!event.time || !["high","low"].includes(event.type) || !finite(event.height)) throw new Error("حدث مد/جزر غير صالح");
        eventCount++;
      }
    }
    if (eventCount<14) throw new Error("عدد أحداث المد والجزر أقل من المتوقع للأسبوع");
    if (typeof data.attribution!=="string" || !data.attribution.trim()) throw new Error("بيان إسناد المصدر غير موجود");
    const nearby=(Array.isArray(data.nearby)?data.nearby:[]).slice(0,3).map(s=>s.name || s.id || "غير مسمى").join("، ") || "لا توجد محطات قريبة مدرجة";
    console.log(`TIDE PASS | ${name} | source=${data.station.source} | kind=${data.station.kind} | datum=${data.datum} | station=${data.station.name} | distance=${data.distanceKm ?? "غير محدد"} km | events=${eventCount} | nearby=${nearby}`);
  } catch(error) {
    failed++;
    console.log(`TIDE FAIL | ${name} | ${error.message}`);
  }
  await sleep(1500);
}
console.log(`نتيجة فحص بنية ومصدر المد والجزر: ${zones.length-failed}/${zones.length}`);
if(failed) process.exitCode=1;
