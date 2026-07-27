/**
 * 航班动态查询服务
 * 自动发现杭州出发所有顺丰(O3)国内货运航班
 */

const axios = require('axios');
const config = require('../config');

const AVIATIONSTACK_BASE = 'http://api.aviationstack.com/v1';

// 排除的机场（周边省市，不需要监控）
// 新航线会自动纳入监控，无需手动添加
const EXCLUDED_AIRPORTS = new Set([
  'PVG', 'SHA', // 上海
  'NKG', 'WUX', // 江苏（南京、无锡）
  'HFE',        // 安徽（合肥）
  'HGH',        // 杭州（出发地本身）
]);

// 国际航班目的地（非中国大陆，无天气数据）
const INTERNATIONAL_AIRPORTS = new Set([
  'KIX', 'NRT', 'ICN', 'TPE', 'LAX', 'JFK', 'MAA', 'ANC', 'SIN', 'BKK',
]);

/**
 * 判断是否需要监控该目的地
 * 排除：国际航班 + 周边省市
 */
function shouldMonitor(iata) {
  return !EXCLUDED_AIRPORTS.has(iata) && !INTERNATIONAL_AIRPORTS.has(iata);
}

/**
 * 查询从杭州出发的所有顺丰货运航班（仅国内）
 */
async function getSFFlightsFromHangzhou() {
  if (!config.api.aviationStackKey) {
    console.warn('[航班] AviationStack API Key 未配置，跳过航班动态查询');
    return [];
  }

  try {
    const url = `${AVIATIONSTACK_BASE}/flights`;
    const resp = await axios.get(url, {
      params: {
        access_key: config.api.aviationStackKey,
        dep_iata: config.departure.iata,
        airline_iata: config.sfAirlineIata,
        limit: 100,
      },
    });

    const allFlights = (resp.data.data || []).map(normalizeFlight);

    // 过滤：排除国际航班和周边省市
    const filteredFlights = allFlights.filter((f) => shouldMonitor(f.arrAirport));
    const filtered = allFlights.length - filteredFlights.length;

    console.log(`[航班] 从杭州出共 ${allFlights.length} 个航班，过滤 ${filtered} 个，监控 ${filteredFlights.length} 个`);
    return filteredFlights;
  } catch (err) {
    console.error('[航班] 查询顺丰出发航班异常:', err.message);
    return [];
  }
}

/**
 * 标准化航班数据
 */
function normalizeFlight(raw) {
  const flight = raw.flight || {};
  const departure = raw.departure || {};
  const arrival = raw.arrival || {};
  const airline = raw.airline || {};

  return {
    flightNo: flight.iata || 'N/A',
    flightNumber: flight.number || 'N/A',
    airline: airline.name || '顺丰航空',
    status: raw.flight_status || 'unknown',
    depAirport: departure.iata || 'N/A',
    depScheduled: departure.scheduled || null,
    depActual: departure.actual || departure.estimated || null,
    depDelay: departure.delay != null ? parseInt(departure.delay) : null,
    arrAirport: arrival.iata || 'N/A',
    arrScheduled: arrival.scheduled || null,
    arrActual: arrival.actual || arrival.estimated || null,
    arrDelay: arrival.delay != null ? parseInt(arrival.delay) : null,
  };
}

/**
 * 评估单个航班风险
 * - 取消/备降 = 红色预警（无法起飞）
 * - 任何延误 = 黄色关注
 */
function evaluateFlightRisk(flight) {
  const reasons = [];
  let riskScore = 0;

  if (flight.status === 'cancelled') {
    reasons.push('航班已取消，无法起飞');
    riskScore = 10; // 确保红色
  } else if (flight.status === 'diverted') {
    reasons.push('航班已备降，无法起飞');
    riskScore = 10; // 确保红色
  } else if (flight.depDelay != null && flight.depDelay > 0) {
    reasons.push(`起飞延误 ${flight.depDelay} 分钟`);
    riskScore = 3; // 黄色关注
  }

  let level;
  if (riskScore >= 5) level = 'red';
  else if (riskScore >= 2) level = 'yellow';
  else level = 'green';

  return { level, riskScore, reasons };
}

/**
 * 按目的地分组航班，并自动发现所有目的地
 */
async function checkAllFlights() {
  console.log('[航班] 开始查询所有顺丰国内货运航班...');

  const allFlights = await getSFFlightsFromHangzhou();

  // 评估每个航班的风险
  const evaluatedFlights = allFlights.map((f) => ({
    ...f,
    ...evaluateFlightRisk(f),
  }));

  // 按目的地机场分组
  const destMap = {};
  for (const f of evaluatedFlights) {
    const arrIata = f.arrAirport;
    if (!destMap[arrIata]) {
      destMap[arrIata] = { iata: arrIata, flights: [] };
    }
    destMap[arrIata].flights.push(f);
  }

  const destinations = Object.values(destMap);
  console.log(`[航班] 国内目的地 ${destinations.length} 个，共 ${evaluatedFlights.length} 个航班`);

  return { destinations, allFlights: evaluatedFlights };
}

module.exports = {
  getSFFlightsFromHangzhou,
  evaluateFlightRisk,
  checkAllFlights,
  shouldMonitor,
};
