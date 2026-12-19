'use client';

import React, { useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context';
import { Popover, PopoverContent, PopoverTrigger } from '../../../primitives/popover';
import type { BulkActionConfig } from '../types/index';

/**
 * "selected" agreeing with the count: Polish says 1 zaznaczony, 2 zaznaczone,
 * 5 zaznaczonych — one word for every count read "1 zaznaczonych". The plural
 * category comes from Intl.PluralRules; a locale without a form for it falls
 * back to the plain `selected` key.
 */
function selectedWord(t: (key: string, fallback?: string) => string, locale: string | null | undefined, count: number): string {
  let category: string = 'other';
  try {
    category = new Intl.PluralRules(locale || 'en').select(count);
  } catch {
    // An unknown locale tag: keep "other".
  }
  const plain = t('dynamicTable.bulk.selected', 'selected');
  const key = category === 'one' ? 'selectedOne' : category === 'few' ? 'selectedFew' : category === 'many' ? 'selectedMany' : null;
  return key ? t(`dynamicTable.bulk.${key}`, plain) : plain;
}

export interface BulkActionsBarProps {
  /** Number of currently selected rows. */
  count: number;
  /** Disables the actions while a bulk operation is in flight. */
  busy?: boolean;
  /**
   * Run the batch delete over the selected rows. Present only when the table
   * defines `onBulkDelete`.
   */
  onDelete?: () => void;
  /** Clear the whole selection (deselect all). */
  onClear: () => void;
  /** Per-table batch actions (`uiConfig.bulkActions`), after Delete. */
  actions?: BulkActionConfig[];
  /** The currently-selected row ids — passed to each custom action's callbacks. */
  selectedIds?: string[];
  /**
   * 0.14.58 (`uiConfig.bulkBarPlacement: 'above'`) — the bar in the band above the table: 'Selected: N', the
   * actions, and a 'Deselect' button at the end instead of the leading checkbox (which lines up with the checkbox
   * column only over the header row).
   */
  placement?: 'above';
}

/** 0.14.58 — a bulk action with a `menu`: the button opens its items, each run with the selected ids. */
const BulkActionMenuButton: React.FC<{ action: BulkActionConfig; ids: string[]; busy?: boolean }> = ({ action, ids, busy }) => {
  const [open, setOpen] = useState(false);
  const items = action.menu ?? [];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="hot-bulk-bar-action"
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={busy || items.length === 0 || action.disabled?.(ids)}
        >
          {action.icon}
          <span>{action.label}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {/* `hot-export-menu` gives this portalled surface the grid's menu look (see ExportMenu). */}
      <PopoverContent align="start" className="hot-export-menu min-w-[160px] p-1" role="menu" aria-label={action.label}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="hot-export-menu-item"
            disabled={item.disabled?.(ids)}
            onClick={() => {
              setOpen(false);
              void item.onClick(ids);
            }}
          >
            {item.label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
};

/**
 * Grouped-actions bar. Sits below the perspective tabs and above the column
 * headers while rows are selected. It carries only the actions the table
 * defines in code (Delete via `onBulkDelete`, plus `uiConfig.bulkActions`);
 * DynamicTable does not render it at all for a table that defines none. The
 * leading checkbox clears the selection.
 */
const BulkActionsBar: React.FC<BulkActionsBarProps> = ({ count, busy, onDelete, onClear, actions, selectedIds, placement }) => {
  const t = useT();
  const locale = useLocale();
  const ids = selectedIds ?? [];
  const above = placement === 'above';
  return (
    <div
      className="hot-bulk-bar"
      role="toolbar"
      aria-label={t('dynamicTable.bulk.ariaLabel', 'Bulk actions')}
      data-placement={placement}
    >
      {above ? (
        <span className="hot-bulk-bar-count">
          {t('dynamicTable.bulk.selectedCount', 'Selected: {count}', { count })}
        </span>
      ) : (
        <>
          <input
            type="checkbox"
            className="hot-row-select hot-bulk-bar-checkbox"
            checked
            readOnly
            onClick={onClear}
            disabled={busy}
            aria-label={t('dynamicTable.bulk.clear', 'Deselect all')}
            title={t('dynamicTable.bulk.clear', 'Deselect all')}
          />
          <span className="hot-bulk-bar-count">
            {count} {selectedWord(t, locale, count)}
          </span>
        </>
      )}
      {onDelete && (
        <button type="button" className="hot-bulk-bar-action" onClick={onDelete} disabled={busy}>
          <Trash2 size={12} aria-hidden="true" />
          <span>{t('dynamicTable.bulk.delete', 'Delete')}</span>
        </button>
      )}
      {actions?.map((action) =>
        action.menu ? (
          <BulkActionMenuButton key={action.id} action={action} ids={ids} busy={busy} />
        ) : (
          <button
            key={action.id}
            type="button"
            className="hot-bulk-bar-action"
            onClick={() => action.onClick?.(ids)}
            disabled={busy || action.disabled?.(ids)}
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
        ),
      )}
      {above && (
        <button type="button" className="hot-bulk-bar-action hot-bulk-bar-deselect" onClick={onClear} disabled={busy}>
          {t('dynamicTable.bulk.deselect', 'Deselect')}
        </button>
      )}
    </div>
  );
};

BulkActionsBar.displayName = 'BulkActionsBar';

export default BulkActionsBar;
