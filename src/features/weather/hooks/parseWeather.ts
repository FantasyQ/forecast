import type { TownshipLocation, PointTime, PeriodTime } from "@/lib/schemas/township-weather";
import type { ParsedWeather, ForecastPeriod, ForecastSummary } from "@/features/weather/types";

function isPointTime(t: PointTime | PeriodTime): t is PointTime {
  return "DataTime" in t;
}

function isPeriodTime(t: PointTime | PeriodTime): t is PeriodTime {
  return "StartTime" in t;
}

const TZ = "Asia/Taipei";

function formatHHMM(isoString: string): string {
  return new Date(isoString).toLocaleTimeString("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ,
  });
}

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  const monthDay = date.toLocaleDateString("zh-TW", {
    timeZone: TZ,
    month: "numeric",
    day: "numeric",
  });
  const weekday = date.toLocaleDateString("zh-TW", { timeZone: TZ, weekday: "narrow" });
  return `${monthDay}（${weekday}）`;
}

function buildForecast(loc: TownshipLocation, nowMs: number): ForecastSummary {
  const tempEl = loc.WeatherElement.find((e) => e.ElementName === "溫度");
  const popEl = loc.WeatherElement.find((e) => e.ElementName === "3小時降雨機率");
  const wxEl = loc.WeatherElement.find((e) => e.ElementName === "天氣現象");

  // 取接下來 24 個 3 小時時段（72 小時）
  const popPeriods = (popEl?.Time ?? [])
    .filter(isPeriodTime)
    .filter((period) => Date.parse(period.EndTime) > nowMs)
    .slice(0, 24);

  const periods: ForecastPeriod[] = popPeriods.map((period) => {
    const { StartTime, EndTime } = period;
    const pop =
      (period.ElementValue[0] as Record<string, string>)["ProbabilityOfPrecipitation"] ?? "—";

    // 找該時段內所有逐小時溫度
    const hourlyTemps = (tempEl?.Time ?? [])
      .filter(isPointTime)
      .filter((t) => t.DataTime >= StartTime && t.DataTime < EndTime)
      .map((t) => parseInt((t.ElementValue[0] as Record<string, string>)["Temperature"] ?? "", 10))
      .filter((n) => !isNaN(n));

    const minTemp = hourlyTemps.length ? Math.min(...hourlyTemps).toString() : "—";
    const maxTemp = hourlyTemps.length ? Math.max(...hourlyTemps).toString() : "—";

    // 對應的天氣現象
    const wxPeriod = (wxEl?.Time ?? []).filter(isPeriodTime).find((t) => t.StartTime === StartTime);
    const weather =
      (wxPeriod?.ElementValue[0] as Record<string, string> | undefined)?.["Weather"] ?? "—";
    const weatherCode =
      (wxPeriod?.ElementValue[0] as Record<string, string> | undefined)?.["WeatherCode"] ?? "0";

    const isCurrent = new Date(StartTime).getTime() <= nowMs && nowMs < new Date(EndTime).getTime();

    return {
      startTime: formatHHMM(StartTime),
      endTime: formatHHMM(EndTime),
      date: formatDate(StartTime),
      isCurrent,
      minTemp,
      maxTemp,
      pop,
      weather,
      weatherCode,
    };
  });

  const allTemps = periods
    .flatMap((p) => [parseInt(p.minTemp, 10), parseInt(p.maxTemp, 10)])
    .filter((n) => !isNaN(n));

  return {
    overallMax: allTemps.length ? Math.max(...allTemps).toString() : "—",
    overallMin: allTemps.length ? Math.min(...allTemps).toString() : "—",
    periods,
  };
}

export function parseWeather(loc: TownshipLocation, county: string): ParsedWeather {
  const nowMs = Date.now();
  const hourStart = Math.floor(nowMs / 3_600_000) * 3_600_000;

  function currentValue(elementName: string): Record<string, string> {
    const element = loc.WeatherElement.find((e) => e.ElementName === elementName);
    const time = element?.Time.find((t) =>
      isPointTime(t) ? Date.parse(t.DataTime) >= hourStart : Date.parse(t.EndTime) > nowMs
    );
    return time?.ElementValue[0] ?? {};
  }

  const temp = currentValue("溫度");
  const apparent = currentValue("體感溫度");
  const humidity = currentValue("相對濕度");
  const wind = currentValue("風速");
  const windDir = currentValue("風向");
  const pop = currentValue("3小時降雨機率");
  const wx = currentValue("天氣現象");
  const desc = currentValue("天氣預報綜合描述");

  return {
    locationName: county,
    township: loc.LocationName,
    description: desc["WeatherDescription"] ?? "—",
    weather: wx["Weather"] ?? "—",
    weatherCode: wx["WeatherCode"] ?? "0",
    temperature: temp["Temperature"] ?? "—",
    apparentTemperature: apparent["ApparentTemperature"] ?? "—",
    humidity: humidity["RelativeHumidity"] ?? "—",
    pop: pop["ProbabilityOfPrecipitation"] ?? "—",
    windSpeed: wind["WindSpeed"] ?? "—",
    windDirection: windDir["WindDirection"] ?? "—",
    beaufortScale: wind["BeaufortScale"] ?? "—",
    forecast: buildForecast(loc, nowMs),
  };
}
