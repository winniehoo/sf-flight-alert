/**
 * 天气查询与风险评估服务
 * 使用和风天气(QWeather) API，支持动态目的地
 */

const axios = require('axios');
const config = require('../config');

const QWEATHER_BASE = `https://${config.api.qweatherHost}/v7`;

// IATA 机场代码 → 城市名称映射（用于显示）
const IATA_CITY_MAP = {
  HGH: '杭州', SZX: '深圳', CAN: '广州', PEK: '北京首都', PKX: '北京大兴',
  TFU: '成都天府', CTU: '成都', XIY: '西安', WUH: '武汉', CSX: '长沙',
  CGO: '郑州', HFE: '合肥', NKG: '南京', TAO: '青岛', TSN: '天津',
  KMG: '昆明', CKG: '重庆', PVG: '上海浦东', SHA: '上海虹桥',
  DLC: '大连', CGQ: '长春', HRB: '哈尔滨', SHE: '沈阳',
  FOC: '福州', NNG: '南宁', HAK: '海口', URC: '乌鲁木齐', LHW: '兰州',
  WUX: '无锡', JJN: '泉州', WEF: '潍坊',
  KIX: '大阪', NRT: '东京', LAX: '洛杉矶', MAA: '金奈', ANC: '安克雷奇',
  ICN: '首尔', TPE: '台北',
};

/**
 * 根据 IATA 代码获取城市名
 */
function getCityByIata(iata) {
  return IATA_CITY_MAP[iata] || iata;
}

/**
 * 根据 IATA 代码获取和风天气 location ID
 */
function getQweatherLocation(iata) {
  return config.iataToQweather[iata] || null;
}

/**
 * 获取某地逐小时天气预报（24小时）
 * @param {object} location - { qweatherLocation, city }
 * @returns {Array} 逐小时天气数据
 */
async function getHourlyForecast(location) {
  if (!location.qweatherLocation) {
    console.warn(`[天气] ${location.city}(${location.iata}) 无和风天气 location ID，跳过`);
    return [];
  }
  try {
    const url = `${QWEATHER_BASE}/weather/24h`;
    const resp = await axios.get(url, {
      params: {
        location: location.qweatherLocation,
        key: config.api.qweatherKey,
      },
    });

    if (resp.data.code !== '200') {
      console.error(`[天气] ${location.city} 查询失败:`, resp.data.code);
      return [];
    }

    return (resp.data.hourly || []).map((h) => ({
      time: h.fxTime,
      temp: parseFloat(h.temp),
      icon: h.icon,
      text: h.text,
      windSpeed: parseFloat(h.windSpeed),
      windGust: parseFloat(h.windGust || '0'),
      humidity: parseFloat(h.humidity),
      precip: parseFloat(h.precip),
      vis: parseFloat(h.vis),
      pressure: parseFloat(h.pressure),
    }));
  } catch (err) {
    console.error(`[天气] ${location.city} 请求异常:`, err.message);
    return [];
  }
}

/**
 * 评估单个小时天气数据的风险
 */
function evaluateHourRisk(hourData, thresholds) {
  const reasons = [];
  let riskScore = 0;

  // 能见度检查
  if (hourData.vis < thresholds.visibilityMinMeters) {
    reasons.push(`能见度仅${hourData.vis}m（低于${thresholds.visibilityMinMeters}m）`);
    riskScore += 3;
  } else if (hourData.vis < 1500) {
    reasons.push(`能见度${hourData.vis}m，偏低`);
    riskScore += 1;
  }

  // 风速检查
  if (hourData.windSpeed > thresholds.windSpeedMaxMs) {
    reasons.push(`风速${hourData.windSpeed}m/s（超过${thresholds.windSpeedMaxMs}m/s）`);
    riskScore += 3;
  } else if (hourData.windSpeed > 10) {
    reasons.push(`风速${hourData.windSpeed}m/s，偏大`);
    riskScore += 1;
  }

  // 阵风检查
  if (hourData.windGust > thresholds.windGustMaxMs) {
    reasons.push(`阵风${hourData.windGust}m/s（超过${thresholds.windGustMaxMs}m/s）`);
    riskScore += 3;
  }

  // 降水量检查
  if (hourData.precip > thresholds.precipitationHeavyMmH) {
    reasons.push(`暴雨，降水量${hourData.precip}mm/h`);
    riskScore += 3;
  } else if (hourData.precip > 10) {
    reasons.push(`中雨，降水量${hourData.precip}mm/h`);
    riskScore += 1;
  }

  // 雷暴等恶劣天气
  const severeKeywords = ['雷暴', '冰雹', '台风', '龙卷', '沙尘暴', '暴风雪'];
  const weatherText = hourData.text || '';
  for (const kw of severeKeywords) {
    if (weatherText.includes(kw)) {
      reasons.push(`恶劣天气：${weatherText}`);
      riskScore += 4;
      break;
    }
  }

  // 结冰风险
  if (hourData.temp <= thresholds.temperatureFreezeC && hourData.precip > 0) {
    reasons.push(`冻雨/结冰风险（温度${hourData.temp}°C）`);
    riskScore += 3;
  }

  // 判定风险等级
  let level;
  if (riskScore >= 4) {
    level = 'red';
  } else if (riskScore >= 2) {
    level = 'yellow';
  } else {
    level = 'green';
  }

  return { level, riskScore, reasons };
}

/**
 * 评估某地今晚（18:00~次日06:00）的整体天气风险
 * @param {object} location - { iata, city, qweatherLocation }
 * @returns {object} { level, riskScore, reasons, hourlyRisks, summary }
 */
async function evaluateTonightWeatherRisk(location) {
  const hourly = await getHourlyForecast(location);
  if (hourly.length === 0) {
    return {
      level: 'unknown',
      riskScore: 0,
      reasons: location.qweatherLocation ? ['天气数据获取失败'] : ['未配置该机场的天气查询ID'],
      hourlyRisks: [],
      summary: `${location.city}：天气数据不可用`,
    };
  }

  // 筛选今晚时段（18:00 ~ 次日06:00）
  const now = new Date();
  const tonightHours = hourly.filter((h) => {
    const hourTime = new Date(h.time);
    return hourTime >= now && hourTime < new Date(now.getTime() + 12 * 3600 * 1000);
  });

  // 如果筛选后数据不足，取前6个小时
  const hoursToCheck = tonightHours.length >= 3 ? tonightHours : hourly.slice(0, 6);

  // 评估每个小时的风险
  const hourlyRisks = hoursToCheck.map((h) => ({
    time: h.time,
    text: h.text,
    temp: h.temp,
    windSpeed: h.windSpeed,
    vis: h.vis,
    precip: h.precip,
    ...evaluateHourRisk(h, config.weatherThresholds),
  }));

  // 取最高风险等级作为整体评估
  let maxScore = 0;
  const allReasons = [];
  for (const hr of hourlyRisks) {
    if (hr.riskScore > maxScore) maxScore = hr.riskScore;
    if (hr.reasons.length > 0) {
      const timeStr = new Date(hr.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      allReasons.push(`[${timeStr}] ${hr.reasons.join('；')}`);
    }
  }

  let level;
  if (maxScore >= 4) level = 'red';
  else if (maxScore >= 2) level = 'yellow';
  else level = 'green';

  const levelText = { green: '正常', yellow: '关注', red: '预警', unknown: '未知' };
  const summary = `${location.city}：${levelText[level]}${allReasons.length > 0 ? '（' + allReasons.slice(0, 3).join('，') + '）' : ''}`;

  return { level, riskScore: maxScore, reasons: allReasons, hourlyRisks, summary };
}

/**
 * 根据动态目的地列表查询天气风险
 * @param {Array} destIataCodes - 目的地 IATA 代码数组
 * @returns {object} { departure: {...}, destinations: [{...}] }
 */
async function checkAllRoutesWeather(destIataCodes) {
  console.log(`[天气] 开始查询所有航线天气，目的地: ${destIataCodes.join(', ')}...`);

  // 查询出发地天气
  const departureRisk = await evaluateTonightWeatherRisk(config.departure);
  departureRisk.city = config.departure.city;
  departureRisk.iata = config.departure.iata;

  // 构建目的地位置信息列表（去重）
  const uniqueIatas = [...new Set(destIataCodes)];
  const destLocations = uniqueIatas.map((iata) => ({
    iata,
    city: getCityByIata(iata),
    qweatherLocation: getQweatherLocation(iata),
  }));

  // 查询所有目的地天气（并发，限制并发数）
  const destResults = [];
  const CONCURRENCY = 5;
  for (let i = 0; i < destLocations.length; i += CONCURRENCY) {
    const batch = destLocations.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (loc) => {
        const risk = await evaluateTonightWeatherRisk(loc);
        return { ...risk, city: loc.city, iata: loc.iata };
      })
    );
    destResults.push(...results);
  }

  console.log(`[天气] 查询完成，共 ${destResults.length} 个目的地`);
  return { departure: departureRisk, destinations: destResults };
}

module.exports = {
  getCityByIata,
  getQweatherLocation,
  getHourlyForecast,
  evaluateHourRisk,
  evaluateTonightWeatherRisk,
  checkAllRoutesWeather,
};
