import {
  hasProviderKeyForScope,
  isChatModelEnabled,
  type ModelOption,
  type ModelRef,
} from '@opc/shared/domain';
import type { ChannelInboundMessage } from '../channels/types';
import type { ModelConfigService } from '../models/modelConfigService';
import { stripThinking } from '../pideck/pideckBridge';
import { parseWatchCommand, type WatchCommandParse } from './watchCommands';
import {
  DEAL_WATCH_SUPER_ADMIN_QQ,
  WatchRuleStore,
  groupTargetAddress,
  targetGroupId,
  type WatchRule,
} from './watchRuleStore';

export const DEAL_WATCH_BOT_QQ = '3128058569';

const DEAL_WATCH_SELF_MARKER = '【好价监听】';
const SELF_MESSAGE_PATTERN = new RegExp(`^(?:@\\S*?)?${DEAL_WATCH_SELF_MARKER}`);

const DEFAULT_SOURCE_GROUP_ID = '1090406168';
const DEFAULT_TARGET_GROUP_ID = '531645712';

const MAX_SEEN_MESSAGES = 500;
const MAX_SOURCE_CHARS = 1000;
const MAX_ANALYSIS_CHARS = 800;
const MAX_OUTBOUND_CHARS = 1200;
const PAGE_SIZE = 10;

const SYSTEM_PROMPT = [
  '你是一个 QQ 群消息整理助手。用户会给你一条来自好价分享群的消息，请用中文简短整理，帮读者快速看懂这条消息：',
  '- 识别商品、型号、配置规格',
  '- 提取价格数字、优惠方式（券、满减、补贴等）、购买渠道或链接来源',
  '- 归纳其它要点（时间、库存、地区限制等）',
  '规则：',
  '1. 只整理消息本身写到的信息，不要联网查价，不要推测，也不要评价价格好坏或是否值得买。',
  '2. 消息里没有的内容写「未提及」，不要编造。',
  '3. 输出纯文本，最多 6 行，不要使用 Markdown 标题、代码块或表格。',
].join('\n');

interface AssistantTextResult {
  content?: readonly { type: string; text?: string }[];
  stopReason?: string;
  errorMessage?: string;
}

export interface DealWatchSendInput {
  address: string;
  text: string;
  mentions?: string[];
  forceImage?: boolean;
}

export interface DealWatchDeps {
  models: ModelConfigService;
  rulesPath: string;
  send: (input: DealWatchSendInput) => Promise<{ ok: boolean; messageId?: string; error?: string }>;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isUsableChatModel(model: ModelOption): boolean {
  return model.capability === 'chat' && isChatModelEnabled(model);
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…`;
}

function extractAssistantText(answer: AssistantTextResult): string {
  return (answer.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
}

function buildUserPrompt(message: ChannelInboundMessage): string {
  return [
    `群号：${message.chatId}`,
    `发送者：${message.senderName}`,
    '消息原文：',
    truncate(message.text.trim(), MAX_SOURCE_CHARS),
  ].join('\n');
}

function buildOutboundText(message: ChannelInboundMessage, analysis: string): string {
  const source = truncate(message.text.trim().replace(/\s+/g, ' '), 200);
  const body = [`【好价监听】${message.senderName}`, `原文：${source}`, '', analysis].join('\n');
  return truncate(body, MAX_OUTBOUND_CHARS);
}

export class DealWatchService {
  private readonly seen = new Set<string>();
  private readonly rules: WatchRuleStore;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: DealWatchDeps) {
    this.rules = new WatchRuleStore(deps.rulesPath);
  }

  handleGroupMessage(message: ChannelInboundMessage): boolean {
    if (
      (message.channelId !== 'milky' && message.channelId !== 'onebot') ||
      message.chatKind !== 'group'
    ) {
      return false;
    }
    if (this.isSelfMessage(message)) return false;

    if (message.mentionsBot) {
      const parsed = parseWatchCommand(message.text);
      if (parsed) {
        const reply = this.runCommand(parsed, message);
        void this.deliver(
          message.replyTarget.address,
          `${DEAL_WATCH_SELF_MARKER}${reply}`,
          [message.senderId],
          true,
        );
        return true;
      }
    }

    const matched = this.matchRules(message);
    if (matched.length === 0) return false;
    for (const rule of matched) {
      if (!this.rememberSeen(`${rule.id}:${message.chatId}:${message.messageId}`)) continue;
      this.enqueue(() => this.process(message, rule));
    }
    return true;
  }

  private matchRules(message: ChannelInboundMessage): WatchRule[] {
    const text = message.text.toLowerCase();
    return this.rules
      .listRules()
      .filter(
        (rule) =>
          rule.sourceGroupId === message.chatId && text.includes(rule.keyword.toLowerCase()),
      );
  }

  private rememberSeen(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > MAX_SEEN_MESSAGES) {
      const oldest = this.seen.values().next().value;
      if (oldest) this.seen.delete(oldest);
    }
    return true;
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue
      .then(task)
      .catch((error) => {
        console.warn('[deal-watch] 处理群消息失败', describeError(error));
      });
  }

  private isSelfMessage(message: ChannelInboundMessage): boolean {
    if (message.isBotSender) return true;
    if (message.senderId === DEAL_WATCH_BOT_QQ) return true;
    if (message.senderName === DEAL_WATCH_BOT_QQ) return true;
    return SELF_MESSAGE_PATTERN.test(message.text.trim());
  }

  private runCommand(parsed: WatchCommandParse, message: ChannelInboundMessage): string {
    const name = parsed.kind === 'command' ? parsed.command.name : parsed.name;
    const senderQQ = message.senderId;
    const isSuperAdmin = senderQQ === DEAL_WATCH_SUPER_ADMIN_QQ;
    const isAuthorized = isSuperAdmin || this.rules.isAuthorized(senderQQ);

    if (name === 'help') {
      return parsed.kind === 'invalid' ? parsed.message : this.buildHelpText();
    }

    if (name === 'authorize' || name === 'revoke' || name === 'list-authorized') {
      if (!isSuperAdmin) return '无权限：仅超级管理员可管理授权';
    } else if (!isAuthorized) {
      return '无权限';
    }

    if (parsed.kind === 'invalid') return parsed.message;

    const command = parsed.command;
    switch (command.name) {
      case 'add-rule': {
        const { rule, saved } = this.rules.addRule({
          keyword: command.keyword,
          sourceGroupId: DEFAULT_SOURCE_GROUP_ID,
          targetAddress: groupTargetAddress(
            DEFAULT_TARGET_GROUP_ID,
            message.channelId === 'onebot' ? 'onebot' : 'milky',
          ),
          mentionQQ: senderQQ,
          createdBy: senderQQ,
        });
        const lines = [
          `已新增监控 #${rule.id}`,
          `关键词：${rule.keyword}`,
          `源群：${rule.sourceGroupId}`,
          `目标群：${targetGroupId(rule.targetAddress)}`,
          `@对象：${rule.mentionQQ}`,
        ];
        if (!saved) lines.push('', '（写入规则文件失败，重启后本次改动可能丢失）');
        return lines.join('\n');
      }
      case 'remove-rule': {
        const { rule, saved } = this.rules.removeRule(command.id);
        if (!rule) return `未找到监控规则 #${command.id}`;
        const text = `已取消监控规则 #${command.id}（关键词「${rule.keyword}」）`;
        return saved ? text : `${text}\n（写入规则文件失败，重启后本次改动可能丢失）`;
      }
      case 'list-rules': {
        const rules = this.rules.listRules();
        if (rules.length === 0) return '暂无监控规则';
        const totalPages = Math.ceil(rules.length / PAGE_SIZE);
        if (command.page > totalPages) {
          return `第 ${command.page} 页超出范围（共 ${totalPages} 页）`;
        }
        const start = (command.page - 1) * PAGE_SIZE;
        const pageRules = rules.slice(start, start + PAGE_SIZE);
        const lines = [`监控规则（第 ${command.page}/${totalPages} 页，共 ${rules.length} 条）`];
        for (const rule of pageRules) {
          lines.push(
            '',
            `> **规则 #${rule.id}**`,
            '>',
            `> - **关键词**：${rule.keyword}`,
            `> - **源群**：${rule.sourceGroupId}`,
            `> - **目标群**：${targetGroupId(rule.targetAddress)}`,
            `> - **@对象**：${rule.mentionQQ}`,
            `> - **创建者**：${rule.createdBy}`,
          );
        }
        return lines.join('\n');
      }
      case 'authorize': {
        if (command.qq === DEAL_WATCH_SUPER_ADMIN_QQ) {
          return `QQ ${command.qq} 是超级管理员，无需授权`;
        }
        const { added, saved } = this.rules.authorize(command.qq);
        if (!added) return `QQ ${command.qq} 已在授权名单中`;
        const text = `已授权 QQ ${command.qq}`;
        return saved ? text : `${text}\n（写入规则文件失败，重启后本次改动可能丢失）`;
      }
      case 'revoke': {
        if (command.qq === DEAL_WATCH_SUPER_ADMIN_QQ) {
          return `QQ ${command.qq} 是超级管理员，无法取消授权`;
        }
        const { removed, saved } = this.rules.revoke(command.qq);
        if (!removed) return `QQ ${command.qq} 不在授权名单中`;
        const text = `已取消授权 QQ ${command.qq}`;
        return saved ? text : `${text}\n（写入规则文件失败，重启后本次改动可能丢失）`;
      }
      case 'list-authorized': {
        const users = this.rules.listAuthorizedUsers();
        if (users.length === 0) return '授权名单为空';
        const totalPages = Math.ceil(users.length / PAGE_SIZE);
        if (command.page > totalPages) {
          return `第 ${command.page} 页超出范围（共 ${totalPages} 页）`;
        }
        const start = (command.page - 1) * PAGE_SIZE;
        const pageUsers = users.slice(start, start + PAGE_SIZE);
        return [
          `授权名单（第 ${command.page}/${totalPages} 页，共 ${users.length} 人）`,
          '',
          ...pageUsers.map((qq, index) => `- ${start + index + 1}. ${qq}`),
        ].join('\n');
      }
      case 'help':
        return this.buildHelpText();
    }
  }

  private buildHelpText(): string {
    return [
      '可用指令：',
      '',
      `- 监控 <关键词>：在折扣群 ${DEFAULT_SOURCE_GROUP_ID} 监听关键词，命中后发到群 ${DEFAULT_TARGET_GROUP_ID} 并 @你`,
      '- 取消监控 <编号>：取消规则',
      '- 查看监控 [页码]：分页查看规则（每页 10 条）',
      '- 授权 <QQ号>：授权用户（仅超级管理员）',
      '- 取消授权 <QQ号>：取消授权（仅超级管理员）',
      '- 查看授权 [页码]：分页查看授权名单（每页 10 条，仅超级管理员）',
      '- 帮助：显示本帮助',
      '',
      `权限说明：超级管理员固定 ${DEAL_WATCH_SUPER_ADMIN_QQ}；已授权用户可使用监控、取消监控、查看监控、帮助；未授权用户除帮助外会收到无权限提示。`,
    ].join('\n');
  }

  private async process(message: ChannelInboundMessage, rule: WatchRule): Promise<void> {
    const analysis = await this.analyze(message);
    if (!analysis) return;
    const text = buildOutboundText(message, analysis);
    await this.deliver(rule.targetAddress, text, [rule.mentionQQ]);
  }

  private async deliver(
    address: string,
    text: string,
    mentions: string[],
    forceImage = false,
  ): Promise<void> {
    try {
      const result = await this.deps.send({
        address,
        text,
        mentions,
        ...(forceImage ? { forceImage: true } : {}),
      });
      if (!result.ok) {
        console.warn('[deal-watch] 发送消息失败', address, result.error ?? '未知错误');
      }
    } catch (error) {
      console.warn('[deal-watch] 发送消息失败', address, describeError(error));
    }
  }

  private async analyze(message: ChannelInboundMessage): Promise<string | null> {
    const resolved = this.resolveTarget();
    if ('error' in resolved) {
      console.warn('[deal-watch] 无法调用模型分析', resolved.error);
      return null;
    }
    try {
      const liveModels = await this.deps.models.ensureLiveModels();
      const model = liveModels.getModel(resolved.providerId, resolved.modelId);
      if (!model) {
        console.warn(
          '[deal-watch] 模型尚未就绪',
          `${resolved.providerId}/${resolved.modelId}`,
        );
        return null;
      }
      const answer = (await liveModels.complete(
        model,
        {
          systemPrompt: SYSTEM_PROMPT,
          messages: [
            {
              role: 'user' as const,
              content: [{ type: 'text' as const, text: buildUserPrompt(message) }],
              timestamp: message.timestamp,
            },
          ],
        } as never,
        { temperature: 0.2, maxTokens: 700 } as never,
      )) as unknown as AssistantTextResult;

      if (answer.stopReason === 'error') {
        console.warn('[deal-watch] 模型分析失败', answer.errorMessage ?? '未知错误');
        return null;
      }
      const text = truncate(stripThinking(extractAssistantText(answer)), MAX_ANALYSIS_CHARS);
      if (!text) {
        console.warn('[deal-watch] 模型未返回有效文本', message.messageId);
        return null;
      }
      return text;
    } catch (error) {
      console.warn('[deal-watch] 模型分析失败', describeError(error));
      return null;
    }
  }

  private resolveTarget(): { providerId: string; modelId: string } | { error: string } {
    const providers = this.deps.models.listProviders();
    const defaults = this.deps.models.getDefaults();
    const candidates = [defaults.llm, defaults.router].filter(
      (ref): ref is ModelRef => ref !== null,
    );
    for (const candidate of candidates) {
      const provider = providers.find((entry) => entry.id === candidate.providerId);
      if (!provider || !hasProviderKeyForScope(provider, 'llm')) continue;
      const model = provider.models.find((entry) => entry.id === candidate.modelId);
      if (model && isUsableChatModel(model)) {
        return { providerId: candidate.providerId, modelId: candidate.modelId };
      }
    }
    const fallbackProvider = providers.find(
      (provider) =>
        hasProviderKeyForScope(provider, 'llm') && provider.models.some(isUsableChatModel),
    );
    const fallbackModel = fallbackProvider?.models.find(isUsableChatModel);
    if (fallbackProvider && fallbackModel) {
      return { providerId: fallbackProvider.id, modelId: fallbackModel.id };
    }
    return { error: '请先在「设置 → 模型 → LLM」中启用对话模型并配置凭证' };
  }
}
