import type {
  ChannelAccessConfig,
  ChannelConnectionTestResult,
  ChannelPairingRequest,
  ChannelRuntimeStatus,
  ChannelTargetView,
  ChannelTransportKind,
  ChannelView,
  GitHubRepoListResult,
} from '@opc/shared/domain';
import { formatDingTalkAddress, parseDingTalkAddress } from './dingtalk/dingtalkFormat';
import { formatFeishuAddress, parseFeishuAddress } from './feishu/feishuFormat';
import { parseGitHubAddress } from './github/githubFormat';
import { formatMilkyAddress, parseMilkyAddress } from './milky/milkyFormat';
import { formatOneBotAddress, parseOneBotAddress } from './onebot/onebotFormat';
import { formatQQAddress, parseQQAddress } from './qq/qqFormat';
import { formatSlackAddress, parseSlackAddress } from './slack/slackFormat';
import type { ChannelStore } from './store';
import { formatTelegramAddress, parseTelegramAddress } from './telegram/telegramFormat';
import type {
  ChannelPlugin,
  ChannelPluginContext,
  ChannelSendPayload,
  ChannelSendResult,
  ChannelThinkingCleanup,
} from './types';
import { formatWeComAddress, parseWeComAddress } from './wecom/wecomFormat';

interface LazyChannelPluginSpec {
  id: ChannelPlugin['id'];
  name: string;
  transport: ChannelTransportKind;
  silentPairing?: boolean;
  isConfigured: () => boolean;
  isEnabled: () => boolean;
  shouldMirrorToDesktop: () => boolean;
  getAccessConfig: () => ChannelAccessConfig;
  getSettingsView: () => ChannelView['settings'];
  matchesAddress: (address: string) => boolean;
  formatTargetAddress: (
    chatKind: 'p2p' | 'group',
    ids: { chatId: string; senderId: string },
  ) => string;
  extractDisplayChatId: (address: string) => string;
  load: () => Promise<ChannelPlugin>;
}

/**
 * Wraps an IM channel plugin so its heavy SDK (`@larksuiteoapi/node-sdk`,
 * `dingtalk-stream`, `@wecom/aibot-node-sdk`, `ws`, etc.) is dynamically
 * imported ONLY when that channel is actually enabled, tested, or used.
 * Synchronous read-only metadata methods stay zero-cost via `ChannelStore`.
 */
class LazyChannelPlugin implements ChannelPlugin {
  readonly id: ChannelPlugin['id'];
  readonly name: string;
  readonly transport: ChannelTransportKind;
  readonly silentPairing?: boolean;

  private loaded: ChannelPlugin | null = null;
  private loading: Promise<ChannelPlugin> | null = null;

  constructor(private readonly spec: LazyChannelPluginSpec) {
    this.id = spec.id;
    this.name = spec.name;
    this.transport = spec.transport;
    if (spec.silentPairing) this.silentPairing = true;
  }

  private ensureLoaded(): Promise<ChannelPlugin> {
    if (this.loaded) return Promise.resolve(this.loaded);
    if (!this.loading) {
      this.loading = this.spec
        .load()
        .then((instance) => {
          this.loaded = instance;
          return instance;
        })
        .catch((error) => {
          this.loading = null;
          throw error;
        });
    }
    return this.loading;
  }

  isConfigured(): boolean {
    return this.loaded ? this.loaded.isConfigured() : this.spec.isConfigured();
  }

  isEnabled(): boolean {
    return this.loaded ? this.loaded.isEnabled() : this.spec.isEnabled();
  }

  shouldMirrorToDesktop(): boolean {
    return this.loaded
      ? this.loaded.shouldMirrorToDesktop()
      : this.spec.shouldMirrorToDesktop();
  }

  getAccessConfig(): ChannelAccessConfig {
    return this.loaded ? this.loaded.getAccessConfig() : this.spec.getAccessConfig();
  }

  getRuntimeStatus(): ChannelRuntimeStatus {
    if (this.loaded) return this.loaded.getRuntimeStatus();
    return {
      channelId: this.id,
      transport: this.transport,
      state: 'disabled',
    };
  }

  toChannelView(extra: {
    pendingPairings: ChannelPairingRequest[];
    knownTargets: ChannelTargetView[];
  }): ChannelView {
    if (this.loaded) return this.loaded.toChannelView(extra);
    return {
      id: this.id,
      name: this.name,
      transport: this.transport,
      configured: this.isConfigured(),
      status: this.getRuntimeStatus(),
      settings: this.spec.getSettingsView(),
      pendingPairings: extra.pendingPairings,
      knownTargets: extra.knownTargets,
    } as ChannelView;
  }

  matchesAddress(address: string): boolean {
    return this.loaded ? this.loaded.matchesAddress(address) : this.spec.matchesAddress(address);
  }

  formatTargetAddress(
    chatKind: 'p2p' | 'group',
    ids: { chatId: string; senderId: string },
  ): string {
    return this.loaded
      ? this.loaded.formatTargetAddress(chatKind, ids)
      : this.spec.formatTargetAddress(chatKind, ids);
  }

  extractDisplayChatId(address: string): string {
    return this.loaded
      ? this.loaded.extractDisplayChatId(address)
      : this.spec.extractDisplayChatId(address);
  }

  async start(ctx: ChannelPluginContext): Promise<void> {
    if (!this.loaded && !this.spec.isEnabled()) {
      return;
    }
    const plugin = await this.ensureLoaded();
    await plugin.start(ctx);
  }

  async stop(): Promise<void> {
    if (!this.loaded) return;
    await this.loaded.stop();
  }

  async reconnect(): Promise<void> {
    if (!this.loaded && !this.spec.isEnabled()) return;
    const plugin = await this.ensureLoaded();
    await plugin.reconnect();
  }

  async testConnection(draft?: unknown): Promise<ChannelConnectionTestResult> {
    const plugin = await this.ensureLoaded();
    return plugin.testConnection(draft);
  }

  async listGitHubRepos(draft?: unknown): Promise<GitHubRepoListResult> {
    const plugin = await this.ensureLoaded();
    if (!plugin.listGitHubRepos) {
      return { ok: false, repos: [], error: '该渠道不支持列出 GitHub 仓库' };
    }
    return plugin.listGitHubRepos(draft);
  }

  refreshWatchRepos(): void {
    this.loaded?.refreshWatchRepos?.();
  }

  async sendMessage(payload: ChannelSendPayload): Promise<ChannelSendResult> {
    if (!this.loaded && !this.spec.isEnabled()) {
      return { ok: false, error: `${this.name} 渠道未启用` };
    }
    const plugin = await this.ensureLoaded();
    return plugin.sendMessage(payload);
  }

  async markThinking(messageId: string): Promise<ChannelThinkingCleanup | undefined> {
    if (!this.loaded) return undefined;
    return this.loaded.markThinking?.(messageId);
  }
}

export function createLazyChannelPlugins(store: ChannelStore): ChannelPlugin[] {
  return [
    new LazyChannelPlugin({
      id: 'feishu',
      name: '飞书 / Lark',
      transport: 'socket',
      isConfigured: () => {
        const cfg = store.getFeishuConfig();
        return Boolean(cfg.appId && cfg.appSecret);
      },
      isEnabled: () => store.getFeishuConfig().enabled,
      shouldMirrorToDesktop: () => store.getFeishuConfig().mirrorToDesktop,
      getAccessConfig: () => store.getFeishuConfig().access,
      getSettingsView: () => store.getFeishuSettingsView(),
      matchesAddress: (address) => parseFeishuAddress(address) !== null,
      formatTargetAddress: (_chatKind, ids) => formatFeishuAddress(ids.chatId),
      extractDisplayChatId: (address) => parseFeishuAddress(address) ?? address,
      load: async () => {
        const { FeishuPlugin } = await import('./feishu/feishuPlugin');
        return new FeishuPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'dingtalk',
      name: '钉钉 / DingTalk',
      transport: 'socket',
      isConfigured: () => {
        const cfg = store.getDingTalkConfig();
        return Boolean(cfg.clientId && cfg.clientSecret);
      },
      isEnabled: () => store.getDingTalkConfig().enabled,
      shouldMirrorToDesktop: () => store.getDingTalkConfig().mirrorToDesktop,
      getAccessConfig: () => store.getDingTalkConfig().access,
      getSettingsView: () => store.getDingTalkSettingsView(),
      matchesAddress: (address) => parseDingTalkAddress(address) !== null,
      formatTargetAddress: (chatKind, ids) =>
        formatDingTalkAddress(chatKind, chatKind === 'p2p' ? ids.senderId : ids.chatId),
      extractDisplayChatId: (address) => {
        const parsed = parseDingTalkAddress(address);
        if (!parsed) return address;
        return parsed.chatKind === 'p2p' ? parsed.staffId : parsed.openConversationId;
      },
      load: async () => {
        const { DingTalkPlugin } = await import('./dingtalk/dingtalkPlugin');
        return new DingTalkPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'slack',
      name: 'Slack',
      transport: 'socket',
      isConfigured: () => {
        const cfg = store.getSlackConfig();
        return Boolean(cfg.botToken && cfg.appToken);
      },
      isEnabled: () => store.getSlackConfig().enabled,
      shouldMirrorToDesktop: () => store.getSlackConfig().mirrorToDesktop,
      getAccessConfig: () => store.getSlackConfig().access,
      getSettingsView: () => store.getSlackSettingsView(),
      matchesAddress: (address) => parseSlackAddress(address) !== null,
      formatTargetAddress: (_chatKind, ids) => formatSlackAddress(ids.chatId),
      extractDisplayChatId: (address) => parseSlackAddress(address) ?? address,
      load: async () => {
        const { SlackPlugin } = await import('./slack/slackPlugin');
        return new SlackPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'wecom',
      name: '企业微信 / WeCom',
      transport: 'socket',
      isConfigured: () => {
        const cfg = store.getWeComConfig();
        return Boolean(cfg.botId && cfg.secret);
      },
      isEnabled: () => store.getWeComConfig().enabled,
      shouldMirrorToDesktop: () => store.getWeComConfig().mirrorToDesktop,
      getAccessConfig: () => store.getWeComConfig().access,
      getSettingsView: () => store.getWeComSettingsView(),
      matchesAddress: (address) => parseWeComAddress(address) !== null,
      formatTargetAddress: (chatKind, ids) => {
        const targetId =
          chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
        return formatWeComAddress(chatKind, targetId);
      },
      extractDisplayChatId: (address) => parseWeComAddress(address)?.targetId ?? address,
      load: async () => {
        const { WeComPlugin } = await import('./wecom/wecomPlugin');
        return new WeComPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'telegram',
      name: 'Telegram',
      transport: 'polling',
      isConfigured: () => Boolean(store.getTelegramConfig().botToken),
      isEnabled: () => store.getTelegramConfig().enabled,
      shouldMirrorToDesktop: () => store.getTelegramConfig().mirrorToDesktop,
      getAccessConfig: () => store.getTelegramConfig().access,
      getSettingsView: () => store.getTelegramSettingsView(),
      matchesAddress: (address) => parseTelegramAddress(address) !== null,
      formatTargetAddress: (_chatKind, ids) =>
        formatTelegramAddress(ids.chatId || ids.senderId),
      extractDisplayChatId: (address) => {
        const parsed = parseTelegramAddress(address);
        if (!parsed) return address;
        return parsed.topicId ? `${parsed.chatId}#${parsed.topicId}` : parsed.chatId;
      },
      load: async () => {
        const { TelegramPlugin } = await import('./telegram/telegramPlugin');
        return new TelegramPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'qq',
      name: 'QQ 机器人',
      transport: 'socket',
      isConfigured: () => {
        const cfg = store.getQQConfig();
        return Boolean(cfg.appId && cfg.appSecret);
      },
      isEnabled: () => store.getQQConfig().enabled,
      shouldMirrorToDesktop: () => store.getQQConfig().mirrorToDesktop,
      getAccessConfig: () => store.getQQConfig().access,
      getSettingsView: () => store.getQQSettingsView(),
      matchesAddress: (address) => parseQQAddress(address) !== null,
      formatTargetAddress: (chatKind, ids) => {
        const targetId =
          chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
        return formatQQAddress(chatKind, targetId);
      },
      extractDisplayChatId: (address) => parseQQAddress(address)?.targetId ?? address,
      load: async () => {
        const { QQPlugin } = await import('./qq/qqPlugin');
        return new QQPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'milky',
      name: 'Milky / Yogurt',
      transport: 'socket',
      isConfigured: () => Boolean(store.getMilkyConfig().baseUrl),
      isEnabled: () => store.getMilkyConfig().enabled,
      shouldMirrorToDesktop: () => store.getMilkyConfig().mirrorToDesktop,
      getAccessConfig: () => store.getMilkyConfig().access,
      getSettingsView: () => store.getMilkySettingsView(),
      matchesAddress: (address) => parseMilkyAddress(address) !== null,
      formatTargetAddress: (chatKind, ids) => {
        const targetId =
          chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
        return formatMilkyAddress(chatKind, targetId);
      },
      extractDisplayChatId: (address) => parseMilkyAddress(address)?.targetId ?? address,
      load: async () => {
        const { MilkyPlugin } = await import('./milky/milkyPlugin');
        return new MilkyPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'onebot',
      name: 'OneBot v11 / DeepSuki',
      transport: 'socket',
      isConfigured: () => Boolean(store.getOneBotConfig().baseUrl),
      isEnabled: () => store.getOneBotConfig().enabled,
      shouldMirrorToDesktop: () => store.getOneBotConfig().mirrorToDesktop,
      getAccessConfig: () => store.getOneBotConfig().access,
      getSettingsView: () => store.getOneBotSettingsView(),
      matchesAddress: (address) => parseOneBotAddress(address) !== null,
      formatTargetAddress: (chatKind, ids) => {
        const targetId =
          chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
        return formatOneBotAddress(chatKind, targetId);
      },
      extractDisplayChatId: (address) => parseOneBotAddress(address)?.targetId ?? address,
      load: async () => {
        const { OneBotPlugin } = await import('./onebot/onebotPlugin');
        return new OneBotPlugin(store);
      },
    }),
    new LazyChannelPlugin({
      id: 'github',
      name: 'GitHub',
      transport: 'polling',
      silentPairing: true,
      isConfigured: () => Boolean(store.getGitHubConfig().token),
      isEnabled: () => store.getGitHubConfig().enabled,
      shouldMirrorToDesktop: () => store.getGitHubConfig().mirrorToDesktop,
      getAccessConfig: () => store.getGitHubConfig().access,
      getSettingsView: () => store.getGitHubSettingsView(),
      matchesAddress: (address) => parseGitHubAddress(address) !== null,
      formatTargetAddress: (_chatKind, ids) =>
        ids.chatId.includes('#') ? `github:${ids.chatId}` : ids.chatId || ids.senderId,
      extractDisplayChatId: (address) => {
        const parsed = parseGitHubAddress(address);
        return parsed ? `${parsed.fullRepo}#${parsed.number}` : address;
      },
      load: async () => {
        const { GitHubPlugin } = await import('./github/githubPlugin');
        return new GitHubPlugin(store);
      },
    }),
  ];
}
