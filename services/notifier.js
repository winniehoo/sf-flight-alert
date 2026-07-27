/**
 * 通知推送服务
 * 支持飞书群机器人和企业微信群机器人
 */

const axios = require('axios');
const config = require('../config');

/**
 * 发送飞书群机器人消息（富文本卡片）
 * @param {object} alertResult - 预警结果
 */
async function sendFeishu(alertResult) {
  if (!config.notification.feishuWebhook) {
    console.warn('[通知] 飞书 Webhook 未配置，跳过');
    return;
  }

  const { overallLevel, summary, alerts, timestamp } = alertResult;
  const timeStr = new Date(timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

  // 构建卡片内容
  const levelEmoji = { green: '✅', yellow: '⚠️', red: '🚨', unknown: '❓' };
  const levelColor = { green: 'green', yellow: 'orange', red: 'red', unknown: 'grey' };

  // 构建航线状态列表
  const alertLines = [];
  for (const alert of alerts) {
    if (alert.level !== 'green') {
      const emoji = alert.level === 'red' ? '🔴' : '🟡';
      alertLines.push(`${emoji} **${alert.route}**`);
      for (const reason of alert.reasons.slice(0, 2)) {
        alertLines.push(`  └ ${reason}`);
      }
    }
  }

  // 正常航线统计
  const greenCount = alerts.filter((a) => a.level === 'green').length;
  const redCount = alerts.filter((a) => a.level === 'red').length;
  const yellowCount = alerts.filter((a) => a.level === 'yellow').length;

  let contentText = `**检测时间：** ${timeStr}\n`;
  contentText += `**整体状态：** ${levelEmoji[overallLevel]} ${summary}\n\n`;

  if (alertLines.length > 0) {
    contentText += `**异常航线：**\n${alertLines.join('\n')}\n\n`;
  }

  contentText += `**航线统计：** 🔴预警 ${redCount} | 🟡关注 ${yellowCount} | 🟢正常 ${greenCount}`;

  const card = {
    msg_type: 'interactive',
    card: {
      header: {
        title: {
          tag: 'plain_text',
          content: `${levelEmoji[overallLevel]} 顺丰空运起飞预警 - ${timeStr}`,
        },
        template: levelColor[overallLevel],
      },
      elements: [
        {
          tag: 'div',
          text: {
            tag: 'lark_md',
            content: contentText,
          },
        },
        {
          tag: 'action',
          actions: [
            {
              tag: 'button',
              text: {
                tag: 'plain_text',
                content: '查看详细看板',
              },
              type: 'primary',
              url: `http://localhost:${config.port}`,
            },
          ],
        },
      ],
    },
  };

  try {
    await axios.post(config.notification.feishuWebhook, card);
    console.log('[通知] 飞书消息发送成功');
  } catch (err) {
    console.error('[通知] 飞书消息发送失败:', err.message);
  }
}

/**
 * 发送企业微信群机器人消息（Markdown）
 * @param {object} alertResult - 预警结果
 */
async function sendWecom(alertResult) {
  if (!config.notification.wecomWebhook) {
    console.warn('[通知] 企业微信 Webhook 未配置，跳过');
    return;
  }

  const { overallLevel, summary, alerts, timestamp } = alertResult;
  const timeStr = new Date(timestamp).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

  const levelEmoji = { green: '✅', yellow: '⚠️', red: '🚨', unknown: '❓' };

  let markdown = `## ${levelEmoji[overallLevel]} 顺丰空运起飞预警\n`;
  markdown += `> 检测时间：${timeStr}\n\n`;
  markdown += `**${summary}**\n\n`;

  // 异常航线
  const abnormalAlerts = alerts.filter((a) => a.level !== 'green');
  if (abnormalAlerts.length > 0) {
    markdown += `**异常航线：**\n`;
    for (const alert of abnormalAlerts) {
      const emoji = alert.level === 'red' ? '🔴' : '🟡';
      markdown += `${emoji} **${alert.route}**\n`;
      for (const reason of alert.reasons.slice(0, 2)) {
        markdown += `> ${reason}\n`;
      }
    }
    markdown += '\n';
  }

  // 统计
  const redCount = alerts.filter((a) => a.level === 'red').length;
  const yellowCount = alerts.filter((a) => a.level === 'yellow').length;
  const greenCount = alerts.filter((a) => a.level === 'green').length;
  markdown += `**航线统计：** 🔴预警 ${redCount} | 🟡关注 ${yellowCount} | 🟢正常 ${greenCount}`;

  const payload = {
    msgtype: 'markdown',
    markdown: {
      content: markdown,
    },
  };

  try {
    await axios.post(config.notification.wecomWebhook, payload);
    console.log('[通知] 企业微信消息发送成功');
  } catch (err) {
    console.error('[通知] 企业微信消息发送失败:', err.message);
  }
}

/**
 * 根据配置发送通知
 * @param {object} alertResult - 预警结果
 */
async function notify(alertResult) {
  const channel = config.notification.channel;
  console.log(`[通知] 当前通知渠道: ${channel}`);

  // 只在有预警或整体状态非绿色时发送
  if (alertResult.overallLevel === 'green') {
    console.log('[通知] 整体状态正常，跳过通知推送');
    return;
  }

  if (channel === 'feishu' || channel === 'both') {
    await sendFeishu(alertResult);
  }

  if (channel === 'wecom' || channel === 'both') {
    await sendWecom(alertResult);
  }
}

module.exports = {
  sendFeishu,
  sendWecom,
  notify,
};
