require('dotenv').config();
const express = require('express');
const { fetch } = require('undici');
const { z } = require('zod');
const app = express();
const PORT = 3000;

// 跨域配置
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
app.use(express.json({ limit: '15mb' }));

const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY;
const DEEPSEEK_API_URL = 'https://api.deepseek.com/v1/chat/completions';

// Zod 仅用于后端参数校验
const MathCalcSchema = z.object({
  a: z.number().describe("第一个运算数字"),
  op: z.enum(["+", "-", "*", "/"]).describe("四则运算符号，仅支持 + - * /"),
  b: z.number().describe("第二个运算数字")
});

// 手动标准JSON Schema，彻底解决400 schema报错
const tools = [
  {
    type: "function",
    function: {
      name: "math_calc",
      description: "执行四则数学计算，用户提出加减乘除运算时必须调用，禁止AI心算估算",
      parameters: {
        type: "object",
        required: ["a", "op", "b"],
        properties: {
          a: { type: "number", description: "第一个运算数字" },
          op: { type: "string", enum: ["+", "-", "*", "/"], description: "四则运算符号，仅支持 + - * /" },
          b: { type: "number", description: "第二个运算数字" }
        }
      }
    }
  }
];

// 工具执行逻辑
const toolExecutor = {
  math_calc: (args) => {
    const { a, op, b } = MathCalcSchema.parse(args);
    let result;
    switch (op) {
      case "+": result = a + b; break;
      case "-": result = a - b; break;
      case "*": result = a * b; break;
      case "/": result = a / b; break;
      default: throw new Error("不支持的运算符");
    }
    return { calc_expression: `${a}${op}${b}`, result };
  }
};

const MAX_TOOL_ROUND = 10;//最大轮次是分步骤解决的复杂程度

// SSE流式接口【关键修复：直接输出纯文本data，不包裹JSON对象】
app.post('/api/chat-stream', async (req, res) => {
  const originMessages = req.body.messages;
  const baseParams = {
    model: "deepseek-chat",
    stream: true,
    temperature: 0.7,
    tools: tools,
    messages: [...originMessages]
  };
  let toolRound = 0;
  let isHeaderSent = false;
  let streamEnded = false;

  try {
    while (toolRound < MAX_TOOL_ROUND) {
      toolRound++;
      console.log(`\n===== 第${toolRound}轮LLM请求 =====`);
      console.log("本次完整messages上下文：", JSON.stringify(baseParams.messages, null, 2));

      if (!isHeaderSent) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        isHeaderSent = true;
      }

      if (!DEEPSEEK_KEY) throw new Error("未配置.env DEEPSEEK_KEY");
      const upstreamResp = await fetch(DEEPSEEK_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${DEEPSEEK_KEY}`
        },
        body: JSON.stringify(baseParams)
      });
      console.log("DeepSeek接口状态码：", upstreamResp.status);
      if (!upstreamResp.ok) {
        const errText = await upstreamResp.text();
        throw new Error(`HTTP${upstreamResp.status} 上游错误：${errText}`);
      }

      const reader = upstreamResp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = "";
      let fullToolCall = null;
      let textContent = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const trimLine = line.trim();
          if (!trimLine || !trimLine.startsWith("data: ")) continue;
          const jsonRaw = trimLine.replace("data: ", "");
          if (jsonRaw === "[DONE]") break;
          const chunk = JSON.parse(jsonRaw);
          const delta = chunk.choices?.[0]?.delta;

          // 【修复核心】直接输出原始文本，前端EventSource直接读取
          if (delta.content && !streamEnded) {
            textContent += delta.content;
            // 输出标准DeepSeek JSON分片，前端可正常parse解析
            const chunk = {
              choices: [
                {
                  delta: {
                    content: delta.content
                  }
                }
              ]
            };
            res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          }

          if (delta.tool_calls && delta.tool_calls.length > 0) {
            const callChunk = delta.tool_calls[0];
            if (!fullToolCall) {
              fullToolCall = {
                type: "function",
                function: { arguments: "" }
              };
            }
            if (callChunk.function?.arguments) {
              fullToolCall.function.arguments += callChunk.function.arguments;
            }
            fullToolCall.id = callChunk.id || fullToolCall.id;
            fullToolCall.function.name = callChunk.function?.name || fullToolCall.function.name;
            console.log("tool_calls分片增量：", callChunk);
          }
        }
      }

      if (fullToolCall && fullToolCall.function?.name) {
        console.log("\n===== 完整tool_calls结构 =====", fullToolCall);
        const toolName = fullToolCall.function.name;
        let toolArgs;
        try {
          toolArgs = JSON.parse(fullToolCall.function.arguments);
          console.log("解析后工具参数：", toolArgs);
        } catch (e) {
          throw new Error("工具参数JSON解析失败：" + e.message);
        }

        if (!toolExecutor[toolName]) throw new Error(`不存在工具：${toolName}，禁止编造工具`);
        const toolResult = toolExecutor[toolName](toolArgs);
        console.log("工具执行返回结果：", toolResult);

        baseParams.messages.push({
          type: "assistant",
          role: "assistant",
          tool_calls: [fullToolCall]
        });
        baseParams.messages.push({
          type: "tool",
          role: "tool",
          tool_call_id: fullToolCall.id,
          name: toolName,
          content: JSON.stringify(toolResult)
        });
        continue;
      } else {
        console.log("无工具调用，最终回答文本：", textContent);
        if (!streamEnded) {
          res.write(`data: [DONE]\n\n`);
          res.end();
          streamEnded = true;
        }
        break;
      }
    }

    if (toolRound >= MAX_TOOL_ROUND && !streamEnded) {
      res.write(`data: 已达到工具调用最大轮次，停止查询\n\ndata: [DONE]\n\n`);
      res.end();
      streamEnded = true;
    }
  } catch (err) {
    console.error("中转服务全局异常：", err);
    if (!streamEnded) {
      res.write(`data: 服务异常：${err.message}\n\ndata: [DONE]\n\n`);
      res.end();
      streamEnded = true;
    }
  }
});

app.listen(PORT, () => {
  console.log(`✅ 后端启动成功 http://localhost:${PORT}`);
  console.log(`✅ 工具：math_calc 四则计算器`);
  console.log(`⚠️ 测试提问：计算 99*128+77`);
});