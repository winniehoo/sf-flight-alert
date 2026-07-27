/**
 * 顺丰空运起飞预警系统 - 配置
 * 自动发现杭州出发所有顺丰货运航班，无需手动配置目的地
 */

require('dotenv').config();

module.exports = {
  // 顺丰航空 IATA 代码
  sfAirlineIata: 'O3',

  // 出发机场
  departure: {
    city: '杭州',
    airport: '杭州萧山国际机场',
    iata: 'HGH',
    qweatherLocation: '101210101',
  },

  // IATA → 和风天气 Location ID 映射（常用机场）
  // 用于动态查询目的地天气
  iataToQweather: {
    // 华南
    SZX: '101280601', CAN: '101280101', FOC: '101230101', NNG: '101300101', HAK: '101310101',
    // 华北
    PEK: '101010100', PKX: '101010100', TSN: '101030100', TSN: '101030100', SHE: '101070101',
    // 华东
    PVG: '101020100', SHA: '101020100', NKG: '101190101', HFE: '101220101', WUX: '101190201',
    TAO: '101120201', WUH: '101200101',
    // 华中
    CSX: '101250101', CGO: '101180101',
    // 西南
    CTU: '101270101', TFU: '101270101', CKG: '101040100', KMG: '101290101', GUI: '101260101',
    // 西北
    XIY: '101110101', URC: '101130101', LHW: '101160101',
    // 东北
    DLC: '101070201', CGQ: '101060101', HRB: '101050101',
    // 其他
    JJN: '101230501', // 泉州
    WEF: '101120501', // 潍坊
    // 国际（经纬度格式: 经度,纬度）
    KIX: '135.44,34.75',   // 大阪关西
    LAX: '-118.41,33.94',  // 洛杉矶
    MAA: '80.17,13.09',    // 金奈
    ANC: '-149.90,61.17',  // 安克雷奇
    ICN: '126.44,37.46',   // 首尔仁川
    TPE: '121.23,25.08',   // 台北桃园
  },

  // 天气风险阈值
  weatherThresholds: {
    visibilityMinMeters: 800,
    windSpeedMaxMs: 15,
    windGustMaxMs: 20,
    precipitationHeavyMmH: 25,
    temperatureFreezeC: 0,
  },

  // 定时检查时间（24小时制）- 每天下午1点检查一次
  checkSchedule: ['13:00'],

  // API 配置
  api: {
    qweatherKey: process.env.QWEATHER_API_KEY || '',
    qweatherHost: process.env.QWEATHER_HOST || 'devapi.qweather.com',
    aviationStackKey: process.env.AVIATIONSTACK_API_KEY || '',
  },

  // 通知配置
  notification: {
    channel: process.env.NOTIFY_CHANNEL || 'feishu',
    feishuWebhook: process.env.FEISHU_WEBHOOK || '',
    wecomWebhook: process.env.WECOM_WEBHOOK || '',
  },

  // 服务端口
  port: process.env.PORT || 3000,
};
