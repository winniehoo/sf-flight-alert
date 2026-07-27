/**
 * 顺丰空运起飞预警系统 - 主入口
 * Express 服务 + 定时任务
 */

require('dotenv').config();

const express = require('express');
const cron = require('node-cron');
const path = require('path');
const config = require('./config');
const alertService = require('./services/alert');
const notifier = require('./services/notifier');

const app = express();

// 静态文件
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// 缓存最新检查结果
let latestResult = null;

/**
 * 执行检查并推送通知
 */
async function checkAndNotify() {
  try {
    const result = await alertService.runCheck();
    latestResult = result;

    // 只有红色预警（航班无法起飞）时才推送通知
    if (result.overallLevel === 'red') {
      await notifier.notify(result);
    }

    return result;
  } catch (err) {
    console.error('[服务] 检查异常:', err);
    return null;
  }
}

// ====== API 路由 ======

/**
 * 获取最新预警状态
 */
app.get('/api/status', (req, res) => {
  if (!latestResult) {
    return res.json({
      code: 200,
      data: null,
      message: '尚未执行过检查，请点击"立即检查"或等待定时任务执行',
    });
  }
  res.json({ code: 200, data: latestResult });
});

/**
 * 手动触发检查
 */
app.post('/api/check', async (req, res) => {
  console.log('[API] 收到手动检查请求');
  const result = await checkAndNotify();
  if (result) {
    res.json({ code: 200, data: result, message: '检查完成' });
  } else {
    res.json({ code: 500, data: null, message: '检查过程出错' });
  }
});

/**
 * 获取历史预警记录
 */
app.get('/api/history', (req, res) => {
  const history = alertService.loadAlertHistory();
  res.json({ code: 200, data: history });
});

/**
 * 获取配置信息（脱敏）
 */
app.get('/api/config', (req, res) => {
  res.json({
    code: 200,
    data: {
      departure: config.departure,
      sfAirline: config.sfAirlineIata,
      checkSchedule: config.checkSchedule,
      notifyChannel: config.notification.channel,
      hasQweatherKey: !!config.api.qweatherKey,
      hasAviationStackKey: !!config.api.aviationStackKey,
    },
  });
});

// ====== 定时任务 ======

// 设置定时检查任务
for (const time of config.checkSchedule) {
  const [hour, minute] = time.split(':');
  const cronExpr = `${minute} ${hour} * * *`;
  cron.schedule(cronExpr, () => {
    console.log(`[定时] ${time} 定时检查触发`);
    checkAndNotify();
  });
  console.log(`[定时] 已设置每日 ${time} 检查任务`);
}

// ====== 启动服务 ======

const PORT = config.port;
app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  顺丰空运起飞预警系统已启动`);
  console.log(`  看板地址: http://localhost:${PORT}`);
  console.log(`  定时检查: ${config.checkSchedule.join(', ')}`);
  console.log(`  通知渠道: ${config.notification.channel}`);
  console.log(`  和风天气: ${config.api.qweatherKey ? '已配置' : '未配置'}`);
  console.log(`  航班动态: ${config.api.aviationStackKey ? '已配置' : '未配置'}`);
  console.log(`========================================\n`);

  // 启动时自动执行一次检查
  console.log('[启动] 执行首次检查...');
  checkAndNotify();
});
