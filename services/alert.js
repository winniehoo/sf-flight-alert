/**
 * 综合预警逻辑
 * 流程：先查航班→自动发现目的地→查天气→综合预警
 */

const fs = require('fs');
const path = require('path');
const weatherService = require('./weather');
const flightService = require('./flight');

const ALERTS_FILE = path.join(__dirname, '..', 'data', 'alerts.json');

/**
 * 读取历史预警记录
 */
function loadAlertHistory() {
  try {
    if (fs.existsSync(ALERTS_FILE)) {
      return JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('[预警] 读取历史记录失败:', err.message);
  }
  return [];
}

/**
 * 保存预警记录
 */
function saveAlert(alert) {
  const history = loadAlertHistory();
  history.unshift(alert);
  if (history.length > 100) history.length = 100;
  fs.writeFileSync(ALERTS_FILE, JSON.stringify(history, null, 2), 'utf-8');
}

/**
 * 综合天气和航班数据，生成每条航线的预警
 * @param {object} weatherData - { departure, destinations }
 * @param {object} flightData - { destinations: [{iata, flights}], allFlights }
 * @returns {object} 综合预警结果
 */
function generateAlerts(weatherData, flightData) {
  const { departure, destinations: weatherDests } = weatherData;
  const { destinations: flightDests, allFlights } = flightData;
  const alerts = [];
  let overallLevel = 'green';

  const depWeatherLevel = departure.level;
  const depWeatherReasons = departure.reasons || [];

  // 构建天气数据映射（按 IATA）
  const weatherMap = {};
  for (const wd of weatherDests) {
    weatherMap[wd.iata] = wd;
  }

  // 遍历每个航班目的地
  for (const flightDest of flightDests) {
    const arrIata = flightDest.iata;
    const city = weatherService.getCityByIata(arrIata);
    const destWeather = weatherMap[arrIata];
    const routeFlights = flightDest.flights;

    const routeReasons = [];
    let hasRedFlight = false; // 是否有航班无法起飞

    // 检查航班状态：取消/备降 = 红色预警
    for (const flight of routeFlights) {
      if (flight.level === 'red') {
        hasRedFlight = true;
        routeReasons.push(`航班${flight.flightNo}：${flight.reasons.join('；')}`);
      }
    }

    // 天气 + 延误 = 黄色关注
    if (depWeatherLevel === 'red' || depWeatherLevel === 'yellow') {
      routeReasons.push(`出发地杭州天气关注：${depWeatherReasons.slice(0, 1).join('')}`);
    }

    if (destWeather && (destWeather.level === 'red' || destWeather.level === 'yellow')) {
      routeReasons.push(`目的地${city}天气关注：${destWeather.reasons.slice(0, 1).join('')}`);
    }

    // 延误航班 = 黄色关注
    for (const flight of routeFlights) {
      if (flight.level === 'yellow') {
        routeReasons.push(`航班${flight.flightNo}：${flight.reasons.join('；')}`);
      }
    }

    // 判定航线风险等级
    // 红色：只有航班取消/备降（无法起飞）
    // 黄色：天气关注 + 航班延误
    let routeLevel;
    if (hasRedFlight) {
      routeLevel = 'red';
    } else if (routeReasons.length > 0) {
      routeLevel = 'yellow';
    } else {
      routeLevel = 'green';
    }

    if (routeLevel === 'red') overallLevel = 'red';
    else if (routeLevel === 'yellow' && overallLevel !== 'red') overallLevel = 'yellow';

    alerts.push({
      route: `杭州 → ${city}`,
      depIata: 'HGH',
      arrIata,
      level: routeLevel,
      reasons: routeReasons,
      weatherDep: departure.level,
      weatherDest: destWeather ? destWeather.level : 'unknown',
      flights: routeFlights,
    });
  }

  // 按风险等级排序（红色在前）
  const levelOrder = { red: 0, yellow: 1, green: 2 };
  alerts.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);

  return {
    timestamp: new Date().toISOString(),
    overallLevel,
    totalFlights: allFlights.length,
    totalDestinations: flightDests.length,
    summary: generateSummary(overallLevel, alerts),
    alerts,
    weatherData,
    flightData: { allFlights, destinations: flightDests },
  };
}

/**
 * 生成预警摘要
 */
function generateSummary(overallLevel, alerts) {
  const redCount = alerts.filter((a) => a.level === 'red').length;
  const yellowCount = alerts.filter((a) => a.level === 'yellow').length;
  const greenCount = alerts.filter((a) => a.level === 'green').length;
  const levelText = { green: '正常', yellow: '关注', red: '预警' };

  let summary = `整体状态：${levelText[overallLevel]}`;
  if (redCount > 0) summary += ` | ${redCount}条航线预警`;
  if (yellowCount > 0) summary += ` | ${yellowCount}条航线关注`;
  summary += ` | ${greenCount}条航线正常`;
  return summary;
}

/**
 * 执行一次完整的预警检查
 * 流程：查航班 → 发现目的地 → 查天气 → 综合预警
 */
async function runCheck() {
  console.log('[预警] ====== 开始执行预警检查 ======');
  const startTime = Date.now();

  try {
    // 第一步：查询航班，自动发现目的地
    const flightData = await flightService.checkAllFlights();

    if (flightData.destinations.length === 0) {
      console.log('[预警] 未发现任何顺丰货运航班');
      return {
        timestamp: new Date().toISOString(),
        overallLevel: 'green',
        totalFlights: 0,
        totalDestinations: 0,
        summary: '未发现从杭州出发的顺丰货运航班',
        alerts: [],
        weatherData: null,
        flightData,
      };
    }

    // 第二步：提取所有目的地 IATA 代码
    const destIataCodes = flightData.destinations.map((d) => d.iata);

    // 第三步：查询天气（出发地 + 动态目的地）
    const weatherData = await weatherService.checkAllRoutesWeather(destIataCodes);

    // 第四步：生成综合预警
    const result = generateAlerts(weatherData, flightData);

    // 如果有预警，保存记录
    if (result.overallLevel !== 'green') {
      saveAlert(result);
      console.log(`[预警] 发现 ${result.overallLevel === 'red' ? '高风险' : '中风险'} 预警，已保存记录`);
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[预警] ====== 检查完成，${result.totalFlights}个航班，${result.totalDestinations}个目的地，耗时 ${elapsed}s ======`);

    return result;
  } catch (err) {
    console.error('[预警] 检查过程出错:', err);
    return {
      timestamp: new Date().toISOString(),
      overallLevel: 'unknown',
      summary: '检查过程出错：' + err.message,
      alerts: [],
      weatherData: null,
      flightData: null,
      error: err.message,
    };
  }
}

module.exports = {
  generateAlerts,
  generateSummary,
  runCheck,
  loadAlertHistory,
  saveAlert,
};
