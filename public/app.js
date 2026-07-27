/**
 * 顺丰空运起飞预警系统 - 前端逻辑
 */

// 自动刷新间隔（毫秒）
const AUTO_REFRESH_INTERVAL = 60 * 1000; // 1分钟
let refreshTimer = null;

/**
 * 页面加载完成后初始化
 */
document.addEventListener('DOMContentLoaded', () => {
  fetchStatus();
  fetchHistory();
  // 启动自动刷新
  refreshTimer = setInterval(() => {
    fetchStatus();
  }, AUTO_REFRESH_INTERVAL);
});

/**
 * 获取最新状态
 */
async function fetchStatus() {
  try {
    const resp = await fetch('/api/status');
    const json = await resp.json();

    if (json.code === 200 && json.data) {
      renderStatus(json.data);
    } else {
      renderEmpty(json.message || '暂无数据');
    }
  } catch (err) {
    console.error('获取状态失败:', err);
    renderEmpty('获取状态失败，请检查服务是否启动');
  }
}

/**
 * 手动触发检查
 */
async function manualCheck() {
  const btn = document.getElementById('btnCheck');
  btn.disabled = true;
  btn.textContent = '⏳ 检查中...';

  try {
    const resp = await fetch('/api/check', { method: 'POST' });
    const json = await resp.json();

    if (json.code === 200 && json.data) {
      renderStatus(json.data);
      fetchHistory(); // 刷新历史记录
    } else {
      alert(json.message || '检查失败');
    }
  } catch (err) {
    console.error('检查失败:', err);
    alert('检查请求失败，请稍后重试');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 立即检查';
  }
}

/**
 * 获取历史记录
 */
async function fetchHistory() {
  try {
    const resp = await fetch('/api/history');
    const json = await resp.json();

    if (json.code === 200) {
      renderHistory(json.data || []);
    }
  } catch (err) {
    console.error('获取历史失败:', err);
  }
}

/**
 * 渲染状态
 */
function renderStatus(data) {
  const { overallLevel, summary, alerts, weatherData, timestamp, totalFlights, totalDestinations } = data;

  // 更新时间（含日期）
  const timeStr = new Date(timestamp).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  document.getElementById('lastCheck').textContent = `上次检查：${timeStr}`;

  // 整体状态
  const statusEl = document.getElementById('overallStatus');
  statusEl.className = `overall-status status-${overallLevel}`;

  const levelConfig = {
    green: { icon: '✅', text: '全部正常' },
    yellow: { icon: '⚠️', text: '部分航线需关注' },
    red: { icon: '🚨', text: '航线预警' },
    unknown: { icon: '❓', text: '状态未知' },
  };

  const cfg = levelConfig[overallLevel] || levelConfig.unknown;
  statusEl.querySelector('.status-icon').textContent = cfg.icon;
  document.getElementById('overallLevel').textContent = cfg.text;
  document.getElementById('overallSummary').textContent = `${summary}（${totalFlights || 0}个航班，${totalDestinations || 0}个目的地）`;

  // 统计
  document.getElementById('flightCount').textContent = totalFlights || 0;
  document.getElementById('redCount').textContent = alerts.filter((a) => a.level === 'red').length;
  document.getElementById('yellowCount').textContent = alerts.filter((a) => a.level === 'yellow').length;
  document.getElementById('greenCount').textContent = alerts.filter((a) => a.level === 'green').length;

  // 出发地天气
  if (weatherData && weatherData.departure) {
    renderDepartureWeather(weatherData.departure);
  }

  // 航线列表
  renderRoutes(alerts);
}

/**
 * 渲染出发地天气
 */
function renderDepartureWeather(dep) {
  const container = document.getElementById('depWeatherContent');
  const levelText = { green: '正常', yellow: '关注', red: '预警', unknown: '未知' };
  const levelIcon = { green: '🟢', yellow: '🟡', red: '🔴', unknown: '⚪' };

  let html = `<span class="weather-tag level-${dep.level}">`;
  html += `${levelIcon[dep.level]} 杭州：${levelText[dep.level]}`;
  html += `</span>`;

  if (dep.reasons && dep.reasons.length > 0) {
    html += `<div style="width:100%; margin-top:8px; color:#8899aa; font-size:13px;">`;
    html += dep.reasons.slice(0, 5).join('<br>');
    html += `</div>`;
  }

  container.innerHTML = html;
}

/**
 * 渲染航线列表
 */
function renderRoutes(alerts) {
  const container = document.getElementById('routeList');

  if (!alerts || alerts.length === 0) {
    container.innerHTML = '<div class="loading">暂无航线数据</div>';
    return;
  }

  let html = '';
  for (const alert of alerts) {
    const levelText = { green: '正常', yellow: '关注', red: '预警' };
    const badgeClass = `badge-${alert.level}`;

    html += `<div class="route-item level-${alert.level}">`;
    html += `  <div>`;
    html += `    <div class="route-name">${alert.route}`;
    if (alert.flights && alert.flights.length > 0) {
      const flightNos = alert.flights.map(f => f.flightNo).join(', ');
      html += ` <span style="color:#8899aa;font-size:12px;">(${flightNos})</span>`;
    }
    html += `</div>`;
    if (alert.reasons && alert.reasons.length > 0) {
      html += `    <div class="route-reasons">${alert.reasons.slice(0, 2).join(' | ')}</div>`;
    }
    html += `  </div>`;
    html += `  <div class="route-status">`;
    html += `    <span class="route-badge ${badgeClass}">${levelText[alert.level]}</span>`;
    html += `  </div>`;
    html += `</div>`;
  }

  container.innerHTML = html;
}

/**
 * 渲染历史记录
 */
function renderHistory(history) {
  const container = document.getElementById('historyList');

  if (!history || history.length === 0) {
    container.innerHTML = '<div class="loading">暂无历史预警记录</div>';
    return;
  }

  let html = '';
  for (const record of history.slice(0, 20)) {
    const timeStr = new Date(record.timestamp).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
    });

    html += `<div class="history-item level-${record.overallLevel}">`;
    html += `  <div class="history-time">${timeStr}</div>`;
    html += `  <div class="history-summary">${record.summary}</div>`;
    html += `</div>`;
  }

  container.innerHTML = html;
}

/**
 * 渲染空状态
 */
function renderEmpty(message) {
  document.getElementById('overallLevel').textContent = '等待检查';
  document.getElementById('overallSummary').textContent = message;
  document.getElementById('routeList').innerHTML = '<div class="loading">暂无数据</div>';
}
