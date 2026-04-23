// 鲍鲍情感嘴替 - API代理服务
// 使用 @tencent-ai/agent-sdk 调用 CodeBuddy

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { query } from '@tencent-ai/agent-sdk';

const app = express();
app.use(cors());
app.use(express.json({ limit: '50kb' }));

const PORT = process.env.PORT || 3000;

// ===== Health Check =====
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'baobao-advisor-proxy' });
});

// ===== Chat Endpoint =====
app.post('/api/chat', async (req, res) => {
  try {
    const { messages, model } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'messages array is required' });
    }

    // 判断用谁的Key
    const authHeader = req.headers['authorization'] || '';
    const userKey = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const isOwnKey = userKey && userKey !== 'use-baobao-key';

    // 设置环境变量（每次请求动态设置）
    if (isOwnKey) {
      process.env.CODEBUDDY_API_KEY = userKey;
    } else {
      // 用鲍鲍的Key（从环境变量读取，部署时设置）
      // 不需要额外操作，启动时已通过环境变量设置
    }

    // 将 OpenAI 格式的 messages 转换为单个 prompt
    // CodeBuddy SDK 用 query(prompt) 方式，不是 messages 数组
    const prompt = convertMessagesToPrompt(messages);

    // 设置SSE流式响应
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Key-Source', isOwnKey ? 'user' : 'baobao');

    const options = {
      model: model || 'deepseek-v3.1',
      permissionMode: 'bypassPermissions',
      allowedTools: [], // 不需要工具调用，纯对话
    };

    let fullText = '';
    let chunkId = 0;

    // 使用 SDK 的 query() 流式接口
    for await (const msg of query(prompt, options)) {
      // 处理不同类型的消息
      const text = extractText(msg);
      if (text) {
        fullText += text;
        // 转换为 OpenAI SSE 格式
        const sseData = {
          id: `chatcmpl-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: options.model,
          choices: [{
            index: 0,
            delta: { content: text },
            finish_reason: null
          }]
        };
        res.write(`data: ${JSON.stringify(sseData)}\n\n`);
        chunkId++;
      }
    }

    // 发送结束标记
    res.write('data: [DONE]\n\n');
    res.end();

  } catch (err) {
    console.error('Chat error:', err);

    // 如果还没开始流式输出，返回JSON错误
    if (!res.headersSent) {
      res.status(500).json({
        error: {
          message: err.message || 'Internal server error',
          type: 'server_error'
        }
      });
    } else {
      // 已经在流式输出中，发送错误事件
      const errData = {
        id: `chatcmpl-err`,
        object: 'chat.completion.chunk',
        choices: [{
          index: 0,
          delta: { content: '\n\n[连接出错，请稍后重试]' },
          finish_reason: 'stop'
        }]
      };
      res.write(`data: ${JSON.stringify(errData)}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
});

// ===== 将 OpenAI messages 格式转为单个 prompt =====
function convertMessagesToPrompt(messages) {
  // system message 作为前置上下文
  const systemMsgs = messages.filter(m => m.role === 'system');
  const chatMsgs = messages.filter(m => m.role !== 'system');

  let prompt = '';

  // 系统提示
  if (systemMsgs.length > 0) {
    prompt += systemMsgs.map(m => m.content).join('\n\n');
    prompt += '\n\n---\n\n';
  }

  // 对话历史
  if (chatMsgs.length > 1) {
    // 有历史对话，把前面的作为上下文
    const history = chatMsgs.slice(0, -1);
    prompt += '以下是之前的对话记录：\n\n';
    for (const msg of history) {
      const role = msg.role === 'user' ? '用户' : '你';
      prompt += `${role}：${msg.content}\n\n`;
    }
    prompt += '---\n\n';
  }

  // 最新一条用户消息
  const lastMsg = chatMsgs[chatMsgs.length - 1];
  if (lastMsg) {
    prompt += `请回复：${lastMsg.content}`;
  }

  return prompt;
}

// ===== 从 SDK 消息中提取文本 =====
function extractText(msg) {
  if (!msg) return '';

  // AssistantMessage 包含 content blocks
  if (msg.content && Array.isArray(msg.content)) {
    return msg.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('');
  }

  // 直接是文本
  if (typeof msg.content === 'string') {
    return msg.content;
  }

  // StreamEvent 中可能有 delta
  if (msg.delta?.text) {
    return msg.delta.text;
  }

  return '';
}

// ===== 启动 =====
app.listen(PORT, () => {
  console.log(`🪻 鲍鲍嘴替代理服务启动 → http://localhost:${PORT}`);
  console.log(`   健康检查: http://localhost:${PORT}/api/health`);
  console.log(`   聊天接口: POST http://localhost:${PORT}/api/chat`);
});
