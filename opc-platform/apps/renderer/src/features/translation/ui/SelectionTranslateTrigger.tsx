import { useEffect, useRef } from 'react';
import { Languages, Quote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TRANSLATE_MAX_CHARS } from '@opc/shared/domain';
import { cn } from '@/shared/lib/cn';

interface SelectionTranslateTriggerProps {
  position: { left: number; top: number };
  charCount: number;
  overLimit: boolean;
  onOpen: () => void;
  /** When provided (inside quotable chat messages), shows a dual-action Quote + Translate toolbar. */
  onQuote?: () => void;
}

const FOCUSGROUP_TOOLBAR_ATTR = { focusgroup: 'toolbar wrap' } as Record<string, string>;

/**
 * Compact floating selection toolbar anchored near the tail of a text selection
 * inside readable Markdown/message content. Shows Quote & Ask alongside Translate
 * inside chat messages, and stays a single Translate trigger on other surfaces.
 */
export function SelectionTranslateTrigger({
  position,
  charCount,
  overLimit,
  onOpen,
  onQuote,
}: SelectionTranslateTriggerProps) {
  const { t } = useTranslation();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const translateLabel = overLimit
    ? t('translation.triggerOverLimit', { count: charCount, limit: TRANSLATE_MAX_CHARS })
    : t('translation.trigger');

  // Roving-tabindex fallback only when native HTML `focusgroup` is unavailable.
  useEffect(() => {
    if (!onQuote) return undefined;
    if (typeof HTMLElement === 'undefined' || 'focusGroup' in HTMLElement.prototype) {
      return undefined;
    }
    const bar = toolbarRef.current;
    if (!bar) return undefined;
    const items = Array.from(bar.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    if (items.length < 2) return undefined;

    items.forEach((button, idx) => {
      button.tabIndex = idx === 0 ? 0 : -1;
    });

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement) || !items.includes(target)) return;
      items.forEach((button) => {
        button.tabIndex = button === target ? 0 : -1;
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const currentIndex = items.findIndex((button) => button === document.activeElement);
      if (currentIndex === -1) return;
      const rtl = window.getComputedStyle(bar).direction === 'rtl';
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + (rtl ? -1 : 1) + items.length) % items.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex + (rtl ? 1 : -1) + items.length) % items.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = items.length - 1;
      }
      if (nextIndex === null) return;
      event.preventDefault();
      items[nextIndex]?.focus();
    };

    bar.addEventListener('focusin', onFocusIn);
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, [onQuote]);

  if (!onQuote) {
    return (
      <button
        type="button"
        data-translate-ui="true"
        data-testid="selection-translate-trigger"
        aria-label={translateLabel}
        title={translateLabel}
        style={{ position: 'fixed', left: position.left, top: position.top }}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
        className={cn(
          'fixed z-[115] inline-flex min-h-8 min-w-8 items-center justify-center rounded-full border border-line bg-surface text-ink-secondary shadow-popover transition-[transform,border-color,color,background-color] hover:scale-105 hover:border-accent/45 hover:bg-surface-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent select-none',
          overLimit && 'border-warning/50 text-warning hover:border-warning hover:text-warning',
        )}
      >
        <Languages className="size-4" aria-hidden="true" />
        {overLimit ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border border-surface bg-warning"
          />
        ) : null}
      </button>
    );
  }

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={t('translation.selectionActions')}
      data-translate-ui="true"
      data-testid="selection-action-toolbar"
      style={{ position: 'fixed', left: position.left, top: position.top }}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="fixed z-[115] inline-flex items-center gap-0.5 rounded-full border border-line bg-surface p-0.5 text-xs font-medium text-ink shadow-popover select-none"
      {...FOCUSGROUP_TOOLBAR_ATTR}
    >
      <button
        type="button"
        data-testid="selection-quote-trigger"
        aria-label={t('translation.quoteAsk')}
        title={t('translation.quoteAsk')}
        onClick={(event) => {
          event.stopPropagation();
          onQuote();
        }}
        className="inline-flex min-h-7 min-w-7 items-center gap-1.5 rounded-full px-2.5 text-ink transition-colors hover:bg-accent-soft/70 hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Quote className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        <span className="whitespace-nowrap">{t('translation.quoteAskShort')}</span>
      </button>

      <span
        role="separator"
        aria-orientation="vertical"
        className="my-1 h-3.5 shrink-0 border-l border-line"
      />

      <button
        type="button"
        data-testid="selection-translate-trigger"
        aria-label={translateLabel}
        title={translateLabel}
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
        className={cn(
          'relative inline-flex min-h-7 min-w-7 items-center gap-1.5 rounded-full px-2.5 text-ink-secondary transition-colors hover:bg-surface-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          overLimit && 'text-warning hover:text-warning',
        )}
      >
        <Languages className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">{t('translation.translateShort')}</span>
        {overLimit ? (
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-warning"
          />
        ) : null}
      </button>
    </div>
  );
}
