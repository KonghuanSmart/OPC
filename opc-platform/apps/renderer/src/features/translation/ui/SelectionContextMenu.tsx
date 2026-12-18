import { useState } from 'react';
import { Check, ChevronRight, Copy, Languages, Quote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  TRANSLATE_LANGUAGES,
  TRANSLATE_MAX_CHARS,
  type TranslateTargetLanguage,
} from '@opc/shared/domain';
import { cn } from '@/shared/lib/cn';

interface SelectionContextMenuProps {
  position: { left: number; top: number; submenuSide: 'left' | 'right' };
  charCount: number;
  overLimit: boolean;
  targetLanguage: TranslateTargetLanguage;
  onCopy: () => void;
  onQuote?: () => void;
  onTranslate: (targetLanguage: TranslateTargetLanguage) => void;
}

/**
 * Custom right-click menu shown exclusively for active selections inside
 * `[data-translatable="true"]` regions so theme, char-limit hints, and quick
 * multi-language selection integrate natively without overriding form inputs.
 */
export function SelectionContextMenu({
  position,
  charCount,
  overLimit,
  targetLanguage,
  onCopy,
  onQuote,
  onTranslate,
}: SelectionContextMenuProps) {
  const { t } = useTranslation();
  const [submenuOpen, setSubmenuOpen] = useState(false);

  const currentLangLabel =
    TRANSLATE_LANGUAGES.find((entry) => entry.code === targetLanguage)?.label ?? targetLanguage;

  const badgeText = overLimit
    ? t('translation.overLimitMenuHint', { count: charCount, limit: TRANSLATE_MAX_CHARS })
    : t('translation.charCount', { count: charCount, limit: TRANSLATE_MAX_CHARS });

  return (
    <div
      role="menu"
      aria-label={t('translation.title')}
      data-translate-ui="true"
      data-testid="selection-context-menu"
      style={{ position: 'fixed', left: position.left, top: position.top }}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="fixed z-[115] min-w-[236px] max-w-[300px] rounded-xl border border-line bg-surface p-1 text-sm text-ink shadow-popover select-none"
    >
      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setSubmenuOpen(false)}
        onClick={onCopy}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-ink transition-colors hover:bg-surface-hover"
      >
        <Copy className="size-3.5 shrink-0 text-ink-tertiary" aria-hidden="true" />
        <span className="flex-1 truncate">{t('translation.copySelection')}</span>
      </button>

      {onQuote ? (
        <button
          type="button"
          role="menuitem"
          data-testid="context-menu-quote-ask"
          onMouseEnter={() => setSubmenuOpen(false)}
          onClick={onQuote}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-ink transition-colors hover:bg-accent-soft/60"
        >
          <Quote className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="flex-1 truncate">{t('translation.quoteAsk')}</span>
        </button>
      ) : null}

      <div className="my-1 h-px bg-line/80" role="separator" />

      <button
        type="button"
        role="menuitem"
        data-testid="context-menu-translate-primary"
        onMouseEnter={() => setSubmenuOpen(false)}
        onClick={() => onTranslate(targetLanguage)}
        className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm text-ink transition-colors hover:bg-accent-soft/60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Languages className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate font-medium">
            {t('translation.translateToCurrent', { language: currentLangLabel })}
          </span>
        </span>
        <span
          className={cn(
            'shrink-0 rounded px-1.5 py-0.5 font-mono text-3xs tabular-nums',
            overLimit
              ? 'bg-warning/15 font-medium text-warning'
              : 'bg-surface-muted text-ink-tertiary',
          )}
        >
          {badgeText}
        </span>
      </button>

      <div
        className="relative"
        onMouseEnter={() => setSubmenuOpen(true)}
        onMouseLeave={() => setSubmenuOpen(false)}
      >
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={submenuOpen}
          data-testid="context-menu-translate-other"
          onClick={() => setSubmenuOpen((open) => !open)}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink',
            submenuOpen && 'bg-surface-hover text-ink',
          )}
        >
          <span className="flex items-center gap-2">
            <span className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('translation.translateToOther')}</span>
          </span>
          <ChevronRight className="size-3.5 shrink-0 text-ink-quaternary" aria-hidden="true" />
        </button>

        {submenuOpen ? (
          <div
            role="menu"
            data-translate-ui="true"
            data-testid="context-menu-language-submenu"
            className={cn(
              'absolute top-0 z-[116] max-h-[272px] w-[176px] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-popover',
              position.submenuSide === 'right' ? 'left-full ml-1' : 'right-full mr-1',
            )}
          >
            {TRANSLATE_LANGUAGES.map((lang) => {
              const active = lang.code === targetLanguage;
              return (
                <button
                  key={lang.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => onTranslate(lang.code)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-surface-hover hover:text-ink',
                    active ? 'bg-accent-soft/50 font-medium text-accent-ink' : 'text-ink-secondary',
                  )}
                >
                  <span className="truncate">{lang.label}</span>
                  {active ? (
                    <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
