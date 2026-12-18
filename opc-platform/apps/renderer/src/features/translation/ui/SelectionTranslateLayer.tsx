import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TranslateTargetLanguage } from '@opc/shared/domain';
import { copyTextToClipboard } from '@/shared/lib/clipboard';
import { emitBuddySignal } from '@/shared/ui/buddyEvents';
import { useUiPrefs } from '@/shared/prefs/useUiPrefs';
import {
  computeContextMenuPosition,
  computeTranslateCardPosition,
  computeTriggerPosition,
  extractCleanSelection,
  isTranslatableTarget,
  type ExtractedSelection,
  type ViewportSize,
} from '../model/selectionExtract';
import { SelectionContextMenu } from './SelectionContextMenu';
import { SelectionTranslateTrigger } from './SelectionTranslateTrigger';
import {
  TranslationPopoverCard,
  type TranslationCardStatus,
} from './TranslationPopoverCard';

interface TriggerState {
  selection: ExtractedSelection;
  position: { left: number; top: number };
}

interface ContextMenuState {
  selection: ExtractedSelection;
  position: { left: number; top: number; submenuSide: 'left' | 'right' };
}

interface CardState {
  charCount: number;
  usedText: string;
  sourceHint: ExtractedSelection['analysis']['sourceHint'];
  targetLanguage: TranslateTargetLanguage;
  status: TranslationCardStatus;
  translatedText: string;
  error?: string;
  pinned: boolean;
  position: { left: number; top: number };
}

const CARD_ESTIMATED_SIZE = { width: 340, height: 210 };
const MENU_ESTIMATED_SIZE = { width: 252, height: 140 };
const MENU_WITH_QUOTE_ESTIMATED_SIZE = { width: 252, height: 176 };
const SINGLE_TRIGGER_SIZE = { width: 32, height: 32 };
const DUAL_TRIGGER_SIZE = { width: 164, height: 34 };

const DRAG_DISTANCE_THRESHOLD_PX = 6;
const DRAG_TRIGGER_DELAY_MS = 110;
/** Longer delay on tiny-jitter single clicks so click 1 never flashes before click 2 of a double-click. */
const SINGLE_CLICK_TRIGGER_DELAY_MS = 280;
/** Waits past async `selectionchange` (~60ms) and a typical triple-click 3rd click before mounting. */
const DOUBLE_CLICK_TRIGGER_DELAY_MS = 220;
const TRIPLE_CLICK_TRIGGER_DELAY_MS = 110;
const KEYBOARD_SELECTION_DELAY_MS = 180;

function getViewportSize(): ViewportSize {
  if (typeof window === 'undefined') return { width: 1280, height: 800 };
  return {
    width: document.documentElement?.clientWidth || window.innerWidth,
    height: window.innerHeight,
  };
}

function isTranslationOverlayTarget(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  return Boolean(target.closest('[data-translate-ui="true"], [data-select-menu="true"]'));
}

function getSelectionSignature(selection: Selection | null): string | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  return `${selection.anchorOffset}:${selection.focusOffset}:${text}`;
}

function hasNonCollapsedSelection(): boolean {
  if (typeof window === 'undefined') return false;
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.rangeCount > 0);
}

/**
 * Top-level selection and context-menu translation orchestrator mounted in AppShell.
 * Listens across readable Markdown/message surfaces (`[data-translatable="true"]`),
 * coordinates the floating Chrome-style trigger, custom right-click menu, streaming
 * translation popover card, and main-process `AbortController` cancellation.
 */
export function SelectionTranslateLayer() {
  const navigate = useNavigate();
  const { targetLanguage } = useUiPrefs((state) => state.translation);
  const updateTranslation = useUiPrefs((state) => state.updateTranslation);

  const [trigger, setTrigger] = useState<TriggerState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [card, setCard] = useState<CardState | null>(null);

  const activeRequestIdRef = useRef<string | null>(null);
  const triggerTimerRef = useRef<number | null>(null);
  const triggerTimerDueRef = useRef<number>(Infinity);
  const isPointerDownRef = useRef(false);
  const pointerDownPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastGestureMovedPxRef = useRef(0);
  const lastPointerPointRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const pendingSelectionSigRef = useRef<string | null>(null);
  const activeTriggerSigRef = useRef<string | null>(null);
  const dismissedSelectionSigRef = useRef<string | null>(null);
  const overlayRef = useRef({ trigger, contextMenu, card });
  overlayRef.current = { trigger, contextMenu, card };
  const cardPinnedRef = useRef(false);
  cardPinnedRef.current = Boolean(card?.pinned);

  const clearTriggerTimer = useCallback(() => {
    if (triggerTimerRef.current !== null) {
      window.clearTimeout(triggerTimerRef.current);
      triggerTimerRef.current = null;
    }
    triggerTimerDueRef.current = Infinity;
  }, []);

  const cancelActiveTranslation = useCallback(() => {
    const reqId = activeRequestIdRef.current;
    if (!reqId) return;
    activeRequestIdRef.current = null;
    void window.opc?.translation?.cancel(reqId).catch(() => undefined);
  }, []);

  // Subscribe to streaming translation deltas from main process.
  useEffect(() => {
    const bridge = window.opc?.translation;
    if (!bridge) return undefined;
    return bridge.onStreamEvent((event) => {
      if (event.requestId !== activeRequestIdRef.current) return;
      if (event.kind === 'delta' && event.text !== undefined) {
        setCard((prev) =>
          prev
            ? {
                ...prev,
                status: 'translating',
                translatedText: event.text ?? prev.translatedText,
                error: undefined,
              }
            : null,
        );
      } else if (event.kind === 'done' && event.text !== undefined) {
        setCard((prev) =>
          prev
            ? {
                ...prev,
                status: 'done',
                translatedText: event.text ?? prev.translatedText,
                error: undefined,
              }
            : null,
        );
      } else if (event.kind === 'error') {
        setCard((prev) =>
          prev
            ? {
                ...prev,
                status: 'error',
                error: event.error || prev.error,
              }
            : null,
        );
      }
    });
  }, []);

    const executeTranslation = useCallback(
    async (params: {
      text: string;
      target: TranslateTargetLanguage;
      sourceHint: string;
    }) => {
      const bridge = window.opc?.translation;
      if (!bridge) return;

      cancelActiveTranslation();
      const requestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `tr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      activeRequestIdRef.current = requestId;

      try {
        const result = await bridge.translate({
          requestId,
          text: params.text,
          targetLanguage: params.target,
          sourceLanguage: params.sourceHint !== 'auto' ? params.sourceHint : undefined,
        });
        if (activeRequestIdRef.current !== requestId) return;
        activeRequestIdRef.current = null;

        if (result.aborted) return;
        if (!result.ok) {
          setCard((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'error',
                  error: result.error || '翻译失败',
                }
              : null,
          );
          return;
        }

        setCard((prev) =>
          prev
            ? {
                ...prev,
                status: 'done',
                translatedText: result.translatedText ?? prev.translatedText,
                error: undefined,
              }
            : null,
        );
      } catch (caught) {
        if (activeRequestIdRef.current !== requestId) return;
        activeRequestIdRef.current = null;
        setCard((prev) =>
          prev
            ? {
                ...prev,
                status: 'error',
                error: caught instanceof Error ? caught.message : String(caught),
              }
            : null,
        );
      }
    },
    [cancelActiveTranslation],
  );

  const openCardForSelection = useCallback(
    (selection: ExtractedSelection, desiredLanguage: TranslateTargetLanguage) => {
      dismissedSelectionSigRef.current = getSelectionSignature(
        typeof window !== 'undefined' ? window.getSelection() : null,
      );
      pendingSelectionSigRef.current = null;
      activeTriggerSigRef.current = null;
      clearTriggerTimer();
      setTrigger(null);
      setContextMenu(null);

      const viewport = getViewportSize();
      const position = computeTranslateCardPosition(selection.anchorRect, CARD_ESTIMATED_SIZE, viewport);
      const { text, charCount, overLimit, truncatedText, sourceHint } = selection.analysis;

      if (desiredLanguage !== targetLanguage) {
        updateTranslation({ targetLanguage: desiredLanguage });
      }

      if (overLimit) {
        cancelActiveTranslation();
        setCard({
          charCount,
          usedText: truncatedText,
          sourceHint,
          targetLanguage: desiredLanguage,
          status: 'awaiting-truncate',
          translatedText: '',
          pinned: false,
          position,
        });
        return;
      }

      setCard({
        charCount,
        usedText: text,
        sourceHint,
        targetLanguage: desiredLanguage,
        status: 'translating',
        translatedText: '',
        pinned: false,
        position,
      });

      void executeTranslation({
        text,
        target: desiredLanguage,
        sourceHint,
      });
    },
    [cancelActiveTranslation, clearTriggerTimer, executeTranslation, targetLanguage, updateTranslation],
  );

  // Global selection & right-click listeners scoped to `[data-translatable="true"]`.
  useEffect(() => {
    const evaluateTrigger = () => {
      if (overlayRef.current.contextMenu || isPointerDownRef.current) return;
      if (!useUiPrefs.getState().translation.showSelectionTrigger) {
        activeTriggerSigRef.current = null;
        setTrigger(null);
        return;
      }
      const selection = window.getSelection();
      const sig = getSelectionSignature(selection);
      if (!sig || sig === dismissedSelectionSigRef.current) {
        pendingSelectionSigRef.current = null;
        if (!sig) {
          activeTriggerSigRef.current = null;
          setTrigger(null);
        }
        return;
      }
      const extracted = extractCleanSelection(selection, lastPointerPointRef.current);
      if (!extracted) {
        pendingSelectionSigRef.current = null;
        activeTriggerSigRef.current = null;
        setTrigger(null);
        return;
      }
      const position = computeTriggerPosition(
        extracted.tailRect,
        getViewportSize(),
        extracted.quotable ? DUAL_TRIGGER_SIZE : SINGLE_TRIGGER_SIZE,
      );
      pendingSelectionSigRef.current = null;
      activeTriggerSigRef.current = sig;
      setTrigger((prev) => {
        if (
          prev &&
          prev.selection.text === extracted.text &&
          prev.selection.quotable === extracted.quotable &&
          prev.selection.quoteSource === extracted.quoteSource &&
          prev.position.left === position.left &&
          prev.position.top === position.top
        ) {
          return prev;
        }
        return { selection: extracted, position };
      });
    };

    const scheduleTrigger = (delayMs: number, forceReschedule: boolean) => {
      const nextDue = Date.now() + delayMs;
      if (!forceReschedule && triggerTimerRef.current !== null && triggerTimerDueRef.current <= nextDue) {
        return;
      }
      clearTriggerTimer();
      pendingSelectionSigRef.current = getSelectionSignature(window.getSelection());
      triggerTimerDueRef.current = nextDue;
      triggerTimerRef.current = window.setTimeout(() => {
        triggerTimerRef.current = null;
        triggerTimerDueRef.current = Infinity;
        evaluateTrigger();
      }, delayMs);
    };

    const onPointerRelease = (event: MouseEvent | PointerEvent) => {
      if (event.button !== 0) return;
      const wasDown = isPointerDownRef.current;
      if (wasDown && pointerDownPointRef.current) {
        lastGestureMovedPxRef.current = Math.hypot(
          event.clientX - pointerDownPointRef.current.x,
          event.clientY - pointerDownPointRef.current.y,
        );
      }
      isPointerDownRef.current = false;
      pointerDownPointRef.current = null;
      if (isTranslationOverlayTarget(event.target)) return;
      if (!wasDown && !hasNonCollapsedSelection()) return;
      lastPointerPointRef.current = { x: event.clientX, y: event.clientY };

      const isPointerEvent = event.type === 'pointerup';
      const detail = event.detail ?? 0;
      let delayMs: number;
      if (detail >= 3) {
        delayMs = TRIPLE_CLICK_TRIGGER_DELAY_MS;
      } else if (detail === 2) {
        delayMs = DOUBLE_CLICK_TRIGGER_DELAY_MS;
      } else if (isPointerEvent && (event as PointerEvent).pointerType !== 'mouse') {
        delayMs = DRAG_TRIGGER_DELAY_MS;
      } else {
        delayMs =
          lastGestureMovedPxRef.current >= DRAG_DISTANCE_THRESHOLD_PX
            ? DRAG_TRIGGER_DELAY_MS
            : SINGLE_CLICK_TRIGGER_DELAY_MS;
      }
      scheduleTrigger(delayMs, detail >= 2 || wasDown);
    };

    const onDblClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (isTranslationOverlayTarget(event.target)) return;
      isPointerDownRef.current = false;
      pointerDownPointRef.current = null;
      dismissedSelectionSigRef.current = null;
      lastPointerPointRef.current = { x: event.clientX, y: event.clientY };
      scheduleTrigger(DOUBLE_CLICK_TRIGGER_DELAY_MS, true);
    };

    const onPointerReset = () => {
      isPointerDownRef.current = false;
      pointerDownPointRef.current = null;
    };

    const onContextMenu = (event: MouseEvent) => {
      if (isTranslationOverlayTarget(event.target)) return;
      const targetNode = event.target as Node | null;
      if (!isTranslatableTarget(targetNode)) return;

      const extracted = extractCleanSelection(window.getSelection(), {
        x: event.clientX,
        y: event.clientY,
      });
      if (!extracted) return;

      event.preventDefault();
      pendingSelectionSigRef.current = null;
      activeTriggerSigRef.current = null;
      clearTriggerTimer();
      setTrigger(null);
      const position = computeContextMenuPosition(
        { x: event.clientX, y: event.clientY },
        extracted.quotable ? MENU_WITH_QUOTE_ESTIMATED_SIZE : MENU_ESTIMATED_SIZE,
        getViewportSize(),
      );
      setContextMenu({ selection: extracted, position });
    };

    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        dismissedSelectionSigRef.current = null;
        pendingSelectionSigRef.current = null;
        activeTriggerSigRef.current = null;
        clearTriggerTimer();
        setTrigger(null);
        return;
      }
      if (isPointerDownRef.current || overlayRef.current.contextMenu) return;
      const sig = getSelectionSignature(sel);
      if (!sig || sig === dismissedSelectionSigRef.current) return;
      if (sig === activeTriggerSigRef.current) return;

      const hasPending = triggerTimerRef.current !== null;
      if (hasPending && sig === pendingSelectionSigRef.current) return;

      // Selection changed while a previous trigger was visible: hide the stale one
      // immediately and wait for the new selection to settle so it never jumps.
      if (overlayRef.current.trigger) {
        activeTriggerSigRef.current = null;
        setTrigger(null);
      }
      scheduleTrigger(KEYBOARD_SELECTION_DELAY_MS, true);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (isTranslationOverlayTarget(event.target)) return;
      setContextMenu(null);
      if (event.button === 0) {
        isPointerDownRef.current = true;
        pointerDownPointRef.current = { x: event.clientX, y: event.clientY };
        lastGestureMovedPxRef.current = 0;
        dismissedSelectionSigRef.current = null;
        pendingSelectionSigRef.current = null;
        activeTriggerSigRef.current = null;
        clearTriggerTimer();
        setTrigger(null);
        if (!cardPinnedRef.current) {
          setCard((prev) => {
            if (prev) cancelActiveTranslation();
            return null;
          });
        }
      }
    };

    const onScroll = (event: Event) => {
      if (isTranslationOverlayTarget(event.target)) return;
      if (
        typeof HTMLElement !== 'undefined' &&
        (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
      ) {
        return;
      }
      pendingSelectionSigRef.current = null;
      activeTriggerSigRef.current = null;
      clearTriggerTimer();
      setTrigger(null);
      setContextMenu(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const current = overlayRef.current;
      if (current.contextMenu) {
        event.preventDefault();
        event.stopPropagation();
        setContextMenu(null);
        return;
      }
      if (current.trigger) {
        event.preventDefault();
        event.stopPropagation();
        dismissedSelectionSigRef.current = getSelectionSignature(window.getSelection());
        pendingSelectionSigRef.current = null;
        activeTriggerSigRef.current = null;
        clearTriggerTimer();
        setTrigger(null);
        return;
      }
      if (current.card) {
        event.preventDefault();
        event.stopPropagation();
        cancelActiveTranslation();
        setCard(null);
      }
    };

    window.addEventListener('pointerup', onPointerRelease, true);
    window.addEventListener('mouseup', onPointerRelease, true);
    window.addEventListener('pointercancel', onPointerReset, true);
    window.addEventListener('blur', onPointerReset);
    document.addEventListener('dblclick', onDblClick, true);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      clearTriggerTimer();
      isPointerDownRef.current = false;
      pointerDownPointRef.current = null;
      window.removeEventListener('pointerup', onPointerRelease, true);
      window.removeEventListener('mouseup', onPointerRelease, true);
      window.removeEventListener('pointercancel', onPointerReset, true);
      window.removeEventListener('blur', onPointerReset);
      document.removeEventListener('dblclick', onDblClick, true);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [cancelActiveTranslation, clearTriggerTimer]);

  useEffect(() => () => cancelActiveTranslation(), [cancelActiveTranslation]);

  const closeCard = () => {
    cancelActiveTranslation();
    setCard(null);
  };

  const quoteSelection = useCallback(
    (selection: ExtractedSelection) => {
      pendingSelectionSigRef.current = null;
      activeTriggerSigRef.current = null;
      clearTriggerTimer();
      setTrigger(null);
      setContextMenu(null);
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore selection clearing failures in non-DOM environments.
      }
      emitBuddySignal({
        kind: 'quote',
        text: selection.text,
        ...(selection.quoteSource ? { sourceLabel: selection.quoteSource } : {}),
      });
    },
    [clearTriggerTimer],
  );

  return (
    <>
      {trigger && !contextMenu ? (
        <SelectionTranslateTrigger
          position={trigger.position}
          charCount={trigger.selection.analysis.charCount}
          overLimit={trigger.selection.analysis.overLimit}
          onOpen={() => openCardForSelection(trigger.selection, targetLanguage)}
          onQuote={
            trigger.selection.quotable
              ? () => quoteSelection(trigger.selection)
              : undefined
          }
        />
      ) : null}

      {contextMenu ? (
        <SelectionContextMenu
          position={contextMenu.position}
          charCount={contextMenu.selection.analysis.charCount}
          overLimit={contextMenu.selection.analysis.overLimit}
          targetLanguage={targetLanguage}
          onCopy={() => {
            const selected = contextMenu.selection.text;
            setContextMenu(null);
            void copyTextToClipboard(selected);
          }}
          onQuote={
            contextMenu.selection.quotable
              ? () => quoteSelection(contextMenu.selection)
              : undefined
          }
          onTranslate={(lang) => openCardForSelection(contextMenu.selection, lang)}
        />
      ) : null}

      {card ? (
        <TranslationPopoverCard
          charCount={card.charCount}
          sourceHint={card.sourceHint}
          targetLanguage={card.targetLanguage}
          status={card.status}
          translatedText={card.translatedText}
          error={card.error}
          pinned={card.pinned}
          position={card.position}
          onChangeTargetLanguage={(nextLang) => {
            updateTranslation({ targetLanguage: nextLang });
            setCard((prev) =>
              prev
                ? {
                    ...prev,
                    targetLanguage: nextLang,
                    ...(prev.status === 'awaiting-truncate'
                      ? {}
                      : { status: 'translating', translatedText: '', error: undefined }),
                  }
                : null,
            );
            if (card.status !== 'awaiting-truncate') {
              void executeTranslation({
                text: card.usedText,
                target: nextLang,
                sourceHint: card.sourceHint,
              });
            }
          }}
          onConfirmTruncate={() => {
            setCard((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'translating',
                    translatedText: '',
                    error: undefined,
                  }
                : null,
            );
            void executeTranslation({
              text: card.usedText,
              target: card.targetLanguage,
              sourceHint: card.sourceHint,
            });
          }}
          onRetranslate={() => {
            if (card.status === 'awaiting-truncate') return;
            setCard((prev) =>
              prev
                ? { ...prev, status: 'translating', translatedText: '', error: undefined }
                : null,
            );
            void executeTranslation({
              text: card.usedText,
              target: card.targetLanguage,
              sourceHint: card.sourceHint,
            });
          }}
          onTogglePin={() => setCard((prev) => (prev ? { ...prev, pinned: !prev.pinned } : null))}
          onOpenModelSettings={() => {
            closeCard();
            navigate('/settings?page=llm');
          }}
          onPositionChange={(nextPos) =>
            setCard((prev) => (prev ? { ...prev, position: nextPos } : null))
          }
          onClose={closeCard}
        />
      ) : null}
    </>
  );
}
