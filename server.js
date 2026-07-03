/**
 * AI流式聊天中转后端
 * 核心作用：托管API密钥、处理CORS跨域、透传SSE流式分片、捕获上游接口异常
 * 解决前端密钥泄露、跨域、SSE解析报错问题
 */
require('dotenv').config();
const express = require('express');
const { fetch } = require('undici');
const app = express();
const PORT = 3000;

// 跨域全局配置
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  // 预检OPTIONS直接快速放行
  if(req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// 增大请求体上限
app.use(express.json({ limit: '15mb' }));

// 从环境变量读取密钥，不再硬编码
const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY;
const DEEPSEEK_API_URL = 'https://api.deepseek.com/v1/chat/completions';

/**
 * SSE流式对话中转接口
 * POST /api/chat-stream
 */
app.post('/api/chat-stream', async (req, res) => {
  const reqBody = req.body;
  console.log('【前端入参】', JSON.stringify(reqBody, null, 2));

  try {
    // SSE固定响应头声明
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if(!DEEPSEEK_KEY) throw new Error('未配置DEEPSEEK_KEY，请检查根目录.env文件');

    // 发起上游大模型请求
    const upstreamResp = await fetch(DEEPSEEK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_KEY}`
      },
      body: JSON.stringify(reqBody)
    });
    console.log('【DeepSeek响应状态码】', upstreamResp.status);

    // 捕获上游400/401/429等错误
    if(!upstreamResp.ok) {
      const errRawText = await upstreamResp.text();
      throw new Error(`HTTP${upstreamResp.status}，上游详情：${errRawText}`);
    }

    // 流式逐行转发分片
    const reader = upstreamResp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while(true) {
      const {done, value} = await reader.read();
      if(done) break;
      buffer += decoder.decode(value, {stream: true});
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for(const line of lines) {
        if(line.trim()) res.write(`${line}\n`);
      }
    }
    res.end();
    console.log('【流式会话正常结束】');

  } catch(err) {
    console.error('【中转服务异常】', err);
    res.write(`data: {"error":"${err.message}"}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`✅ 中转后端启动成功：http://localhost:${PORT}`);
  console.log(`✅ 流式接口地址：http://localhost:${PORT}/api/chat-stream`);
  console.log(`⚠️ 确认.env已配置DEEPSEEK_KEY密钥`);
});