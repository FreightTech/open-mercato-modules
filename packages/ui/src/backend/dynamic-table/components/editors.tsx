import { isCellReadOnly } from '../utils/readOnly';
import React, { useRef, useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import { Check } from 'lucide-react';
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context';
import { Calendar } from '../../../primitives/calendar';
import { dateFnsLocaleFor, formatTypedDate, isoDatePlaceholderFor, parseTypedDate, parseTypedDateTime, toIsoDay, typedDatePlaceholderFor } from '../../inputs/dateLocale';
import { apiCall } from '../../utils/apiCall';
import { markDateTimeEditor, parseLocaleNumber } from '../utils/dateTimeColumn';
import { markPickerEditor } from '../utils/pickerColumn';
import { CellStoreContext } from '../hooks/index';

interface BaseEditorProps {
    value: any;
    onChange: (newValue: any) => void;
    onSave: (newValue?: any, clearEditing?: boolean) => void; // Accept optional value and clearEditing parameters
    onCancel: () => void;
    col: any;
    inputRef?: React.RefObject<any>;
}

// Portal component for rendering popups outside the cell
const EditorPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        return () => setMounted(false);
    }, []);

    if (!mounted) return null;

    return ReactDOM.createPortal(
        children,
        document.body
    );
};

/**
 * Keeps an open editor popup inside the viewport by its REAL width. `calculatePopupPosition` can only
 * clamp by the cell's width — the popup does not exist yet — so a calendar wider than its cell, opened
 * from a cell in the last visible column, ran past the right edge (GEPARD-442, owner 02.12). Runs from
 * the popup's ref, after React has applied its `left`, so every re-position is clamped too.
 */
export const keepInViewport = (el: HTMLElement | null, margin = 8) => {
    if (!el) return;
    const { left, width } = el.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - margin;
    if (left > maxLeft) el.style.left = `${Math.max(margin, maxLeft)}px`;
    else if (left < margin) el.style.left = `${margin}px`;
};

// Helper to calculate popup position
const POPUP_MAX_HEIGHT = 340;

const calculatePopupPosition = (cellRef: React.RefObject<HTMLElement | null>) => {
    if (!cellRef.current) return { top: 0, left: 0, width: 0, openAbove: false };

    const rect = cellRef.current.getBoundingClientRect();

    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;

    // Use viewport-relative coordinates (fixed positioning)
    let top = rect.bottom + 2;
    let left = rect.left;
    let openAbove = false;

    // Only position above if there's significantly more space above
    // and not enough space below (be more conservative about flipping).
    // When opening above, set top to cell's top edge minus gap; renderers
    // apply translateY(-100%) so the popup's bottom aligns with the cell.
    if (spaceBelow < POPUP_MAX_HEIGHT && spaceAbove > spaceBelow + 100) {
        top = rect.top - 2;
        openAbove = true;
    }

    // Check if popup would go off right side of screen
    const popupWidth = rect.width;
    if (rect.left + popupWidth > viewportWidth - 20) {
        left = viewportWidth - popupWidth - 20;
    }

    // Check if popup would go off left side
    if (left < 10) {
        left = 10;
    }

    return {
        top,
        left,
        width: rect.width,
        openAbove,
    };
};

// TEXT EDITOR (Default)
export const TextEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    inputRef
}) => {
    const [textValue, setTextValue] = useState(String(value ?? ''));

    // Place cursor at end of text after mount so appending text works naturally
    useEffect(() => {
        const el = (inputRef as React.RefObject<HTMLTextAreaElement>)?.current;
        if (el) {
            const len = el.value.length;
            el.setSelectionRange(len, len);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            // Save without clearing editing - navigation hook will handle clearing
            onSave(textValue, false);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
        } else if (e.key === 'Tab') {
            // Save without clearing editing - navigation hook will handle clearing
            onSave(textValue, false);
        }
    };

    return (
        <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            value={textValue}
            onChange={(e) => {
                setTextValue(e.target.value);
                onChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => onSave(textValue, true)}
            className="hot-cell-editor"
        />
    );
};

// NUMERIC EDITOR
export const NumericEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    inputRef
}) => {
    const [textValue, setTextValue] = useState(String(value ?? ''));

    // Polish decimal comma and spaced thousands: "1 850,50" is 1850.5 — parseFloat read it as 1 (07.10).
    const getNumericValue = () => {
        const numVal = parseLocaleNumber(textValue);
        return textValue === '' ? '' : (isNaN(numVal) ? textValue : numVal);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            // Save without clearing editing - navigation hook will handle clearing
            onSave(getNumericValue(), false);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
        } else if (e.key === 'Tab') {
            // Save without clearing editing - navigation hook will handle clearing
            onSave(getNumericValue(), false);
        }
    };

    return (
        <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            value={textValue}
            onChange={(e) => {
                const val = e.target.value;
                setTextValue(val);
                const numVal = parseLocaleNumber(val);
                onChange(val === '' ? '' : (isNaN(numVal) ? val : numVal));
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => onSave(getNumericValue(), true)}
            className="hot-cell-editor hot-numeric-editor"
        />
    );
};

// DATE EDITOR with Calendar Popup
export const DateEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    inputRef
}) => {
    // The app's language, as the form DatePicker has it: Polish month and day names,
    // Monday first, "Wyczyść" / "Dzisiaj" (the picker's own keys).
    const t = useT();
    const appLocale = useLocale();
    const [showCalendar, setShowCalendar] = useState(true);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 0, openAbove: false });
    const cellRef = useRef<HTMLTextAreaElement>(null);
    const calendarRef = useRef<HTMLDivElement>(null);
    // FMS acc-v17 F3.16 (22.10): a typed 'DD.MM.RRRR' is read as that day, the cell shows its day the way the app's
    // language writes it, and what is saved is the day as 'YYYY-MM-DD' — whatever form it was typed in. A cell left as
    // it was saves its own value back untouched.
    const parseDate = (val: any) => parseTypedDate(val);
    const initialText = (() => {
        const parsed = parseTypedDate(value);
        return parsed ? formatTypedDate(parsed, appLocale) : String(value ?? '');
    })();
    const toSaved = (text: string) => {
        if (text === initialText) return String(value ?? '');
        const parsed = parseTypedDate(text);
        return parsed ? toIsoDay(parsed) : text;
    };
    const textValueRef = useRef(initialText); // Track current value for click-outside handler

    const [selectedDate, setSelectedDate] = useState<Date | null>(parseDate(value));
    const [textValue, setTextValue] = useState(initialText);

    // Keep ref in sync with state for click-outside handler
    useEffect(() => {
        textValueRef.current = textValue;
    }, [textValue]);

    // Handle clicks outside both textarea and calendar
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            const isOutsideTextarea = cellRef.current && !cellRef.current.contains(target);
            const isOutsideCalendar = !calendarRef.current || !calendarRef.current.contains(target);

            if (isOutsideTextarea && isOutsideCalendar) {
                onSave(toSaved(textValueRef.current), true);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onSave]);

    useEffect(() => {
        if (cellRef.current) {
            const pos = calculatePopupPosition(cellRef);
            setPosition(pos);
        }

        // Update position on scroll/resize
        const updatePosition = () => {
            if (cellRef.current && showCalendar) {
                const pos = calculatePopupPosition(cellRef);
                setPosition(pos);
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [showCalendar]);

    const handleDateChange = (date: Date | null) => {
        if (date) {
            // Use local date formatting to avoid timezone shifts
            // (toISOString converts to UTC which can shift the date)
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            const formatted = `${year}-${month}-${day}`;

            // Update local state
            setTextValue(formatted);
            setSelectedDate(date);
            setShowCalendar(false);

            // Save and clear editing — handleCellSave will call focusTable()
            // to restore focus to the table container after the editor unmounts.
            onSave(formatted, true);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            // Save without clearing editing - navigation hook will handle clearing
            setShowCalendar(false);
            onSave(toSaved(textValue), false);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setShowCalendar(false);
            onCancel();
        } else if (e.key === 'Tab') {
            // Save without clearing editing - navigation hook will handle clearing
            setShowCalendar(false);
            onSave(toSaved(textValue), false);
        }
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        setTextValue(val);
        onChange(val);

        // Try to parse as date
        const parsed = parseDate(val);
        if (parsed) {
            setSelectedDate(parsed);
        }
    };

    return (
        <>
            <textarea
                ref={(el) => {
                    cellRef.current = el;
                    if (inputRef) {
                        (inputRef as React.MutableRefObject<any>).current = el;
                    }
                }}
                value={textValue}
                onChange={handleTextChange}
                onKeyDown={handleKeyDown}
                onBlur={() => {
                    // Don't save on blur - handled by click-outside or calendar selection
                }}
                className="hot-cell-editor hot-date-editor"
                placeholder={t('dynamicTable.dateEditor.placeholder', typedDatePlaceholderFor(appLocale))}
            />

            {showCalendar && (
                <EditorPortal>
                    <div
                        ref={(el) => { (calendarRef as React.MutableRefObject<HTMLDivElement | null>).current = el; keepInViewport(el); }}
                        className="hot-editor-popup hot-calendar-popup"
                        style={{
                            position: 'fixed',
                            top: `${position.top}px`,
                            left: `${position.left}px`,
                            zIndex: 10000,
                            ...(position.openAbove ? { transform: 'translateY(-100%)' } : {}),
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                        }}
                    >
                        <Calendar
                            mode="single"
                            selected={selectedDate ?? undefined}
                            defaultMonth={selectedDate ?? undefined}
                            onSelect={(day: Date | undefined) => {
                                if (day) handleDateChange(day);
                            }}
                            locale={dateFnsLocaleFor(appLocale)}
                            navLayout="around"
                        />
                        <div className="hot-calendar-footer">
                            <button
                                type="button"
                                className="hot-calendar-footer-btn hot-calendar-clear-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setTextValue('');
                                    setSelectedDate(null);
                                    setShowCalendar(false);
                                    onSave('', true);
                                }}
                            >
                                {t('ui.datePicker.clearButton', 'Clear')}
                            </button>
                            <button
                                type="button"
                                className="hot-calendar-footer-btn hot-calendar-today-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDateChange(new Date());
                                }}
                            >
                                {t('ui.datePicker.todayButton', 'Today')}
                            </button>
                        </div>
                    </div>
                </EditorPortal>
            )}
        </>
    );
};

// DATETIME EDITOR with Calendar + Time Popup
export const DateTimeEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    inputRef
}) => {
    const t = useT();
    const appLocale = useLocale();
    const [showPopup, setShowPopup] = useState(true);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 0, openAbove: false });
    const cellRef = useRef<HTMLTextAreaElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const textValueRef = useRef(String(value ?? ''));

    const parseDateTime = (val: any): { date: Date | null; hours: number; minutes: number } => {
        // '05.10.2026 14:30' is the 5th of October (new Date read it as the 10th of May), as the save reads it.
        const d = parseTypedDateTime(val);
        return d ? { date: d, hours: d.getHours(), minutes: d.getMinutes() } : { date: null, hours: 0, minutes: 0 };
    };

    const initial = parseDateTime(value);
    const [selectedDate, setSelectedDate] = useState<Date | null>(initial.date);
    const [hours, setHours] = useState(initial.hours);
    const [minutes, setMinutes] = useState(initial.minutes);
    const [textValue, setTextValue] = useState(String(value ?? ''));
    const [hoursText, setHoursText] = useState(String(initial.hours).padStart(2, '0'));
    const [minutesText, setMinutesText] = useState(String(initial.minutes).padStart(2, '0'));
    const [hoursEditing, setHoursEditing] = useState(false);
    const [minutesEditing, setMinutesEditing] = useState(false);

    useEffect(() => { textValueRef.current = textValue; }, [textValue]);

    const formatDateTime = (date: Date | null, h: number, m: number): string => {
        if (!date) return '';
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hh = String(h).padStart(2, '0');
        const mm = String(m).padStart(2, '0');
        return `${year}-${month}-${day} ${hh}:${mm}`;
    };

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            const isOutsideTextarea = cellRef.current && !cellRef.current.contains(target);
            const isOutsidePopup = !popupRef.current || !popupRef.current.contains(target);
            if (isOutsideTextarea && isOutsidePopup) {
                onSave(textValueRef.current, true);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onSave]);

    useEffect(() => {
        if (cellRef.current) {
            const pos = calculatePopupPosition(cellRef);
            setPosition(pos);
        }
        const updatePosition = () => {
            if (cellRef.current && showPopup) {
                const pos = calculatePopupPosition(cellRef);
                setPosition(pos);
            }
        };
        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);
        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [showPopup]);

    const handleDateChange = (date: Date | null) => {
        if (date) {
            setSelectedDate(date);
            const formatted = formatDateTime(date, hours, minutes);
            setTextValue(formatted);
            textValueRef.current = formatted;
        }
    };

    const handleTimeChange = (h: number, m: number) => {
        setHours(h);
        setMinutes(m);
        setHoursText(String(h).padStart(2, '0'));
        setMinutesText(String(m).padStart(2, '0'));
        if (selectedDate) {
            const formatted = formatDateTime(selectedDate, h, m);
            setTextValue(formatted);
            textValueRef.current = formatted;
        }
    };

    const handleConfirm = () => {
        // Commit any in-progress time edits before saving
        let h = hours;
        let m = minutes;
        if (hoursEditing) {
            h = parseInt(hoursText, 10);
            if (isNaN(h) || h < 0) h = 0;
            if (h > 23) h = 23;
        }
        if (minutesEditing) {
            m = parseInt(minutesText, 10);
            if (isNaN(m) || m < 0) m = 0;
            if (m > 59) m = 59;
        }
        const finalValue = formatDateTime(selectedDate, h, m);
        setShowPopup(false);
        onSave(finalValue, true);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            setShowPopup(false);
            onSave(textValue, false);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setShowPopup(false);
            onCancel();
        } else if (e.key === 'Tab') {
            setShowPopup(false);
            onSave(textValue, false);
        }
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        setTextValue(val);
        onChange(val);
        const parsed = parseDateTime(val);
        if (parsed.date) {
            setSelectedDate(parsed.date);
            setHours(parsed.hours);
            setMinutes(parsed.minutes);
        }
    };

    return (
        <>
            <textarea
                ref={(el) => {
                    cellRef.current = el;
                    if (inputRef) {
                        (inputRef as React.MutableRefObject<any>).current = el;
                    }
                }}
                value={textValue}
                onChange={handleTextChange}
                onKeyDown={handleKeyDown}
                onBlur={() => {}}
                className="hot-cell-editor hot-date-editor"
                placeholder={`${t('dynamicTable.dateEditor.placeholder', isoDatePlaceholderFor(appLocale))} HH:mm`}
            />

            {showPopup && (
                <EditorPortal>
                    <div
                        ref={(el) => { (popupRef as React.MutableRefObject<HTMLDivElement | null>).current = el; keepInViewport(el); }}
                        className="hot-editor-popup hot-calendar-popup hot-datetime-popup"
                        style={{
                            position: 'fixed',
                            top: `${position.top}px`,
                            left: `${position.left}px`,
                            zIndex: 10000,
                            ...(position.openAbove ? { transform: 'translateY(-100%)' } : {}),
                        }}
                        onMouseDown={(e) => { e.stopPropagation(); }}
                    >
                        <Calendar
                            mode="single"
                            selected={selectedDate ?? undefined}
                            defaultMonth={selectedDate ?? undefined}
                            onSelect={(day: Date | undefined) => {
                                if (day) handleDateChange(day);
                            }}
                            locale={dateFnsLocaleFor(appLocale)}
                            classNames={{
                                month: 'relative space-y-4',
                                month_caption: 'flex justify-center pt-1 items-center',
                                today: 'shadow-[var(--m3-focus-halo)] rounded-md text-m3-on-surface font-semibold',
                            }}
                        />
                        <div style={{ padding: '8px 12px', borderTop: '1px solid var(--m3-outline-variant)', display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
                            <span style={{ fontSize: 'var(--text-body-regular-xs)', color: 'var(--m3-on-surface-variant)', whiteSpace: 'nowrap' }}>{t('ui.dateTimePicker.timeLabel', 'Time')}:</span>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={2}
                                value={hoursEditing ? hoursText : String(hours).padStart(2, '0')}
                                onFocus={(e) => {
                                    setHoursEditing(true);
                                    setHoursText(String(hours));
                                    setTimeout(() => e.target.select(), 0);
                                }}
                                onChange={(e) => {
                                    const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                                    setHoursText(raw);
                                }}
                                onBlur={() => {
                                    let v = parseInt(hoursText, 10);
                                    if (isNaN(v) || v < 0) v = 0;
                                    if (v > 23) v = 23;
                                    setHoursEditing(false);
                                    handleTimeChange(v, minutes);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'ArrowUp') { e.preventDefault(); setHoursEditing(false); handleTimeChange((hours + 1) % 24, minutes); }
                                    if (e.key === 'ArrowDown') { e.preventDefault(); setHoursEditing(false); handleTimeChange((hours + 23) % 24, minutes); }
                                    if (e.key === 'Enter') { e.currentTarget.blur(); }
                                }}
                                className="focus:outline-none focus:shadow-[var(--m3-focus-halo)]"
                                style={{ width: '40px', textAlign: 'center', fontSize: 'var(--text-body-regular-sm)', padding: '4px 6px', border: '1px solid var(--m3-outline)', borderRadius: 'var(--m3-shape-xs)', background: 'var(--m3-surface-container-lowest)', color: 'var(--m3-on-surface)' }}
                            />
                            <span style={{ fontSize: 'var(--text-body-regular-sm)', fontWeight: 600, color: 'var(--m3-on-surface)' }}>:</span>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={2}
                                value={minutesEditing ? minutesText : String(minutes).padStart(2, '0')}
                                onFocus={(e) => {
                                    setMinutesEditing(true);
                                    setMinutesText(String(minutes));
                                    setTimeout(() => e.target.select(), 0);
                                }}
                                onChange={(e) => {
                                    const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                                    setMinutesText(raw);
                                }}
                                onBlur={() => {
                                    let v = parseInt(minutesText, 10);
                                    if (isNaN(v) || v < 0) v = 0;
                                    if (v > 59) v = 59;
                                    setMinutesEditing(false);
                                    handleTimeChange(hours, v);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'ArrowUp') { e.preventDefault(); setMinutesEditing(false); handleTimeChange(hours, (minutes + 1) % 60); }
                                    if (e.key === 'ArrowDown') { e.preventDefault(); setMinutesEditing(false); handleTimeChange(hours, (minutes + 59) % 60); }
                                    if (e.key === 'Enter') { e.currentTarget.blur(); }
                                }}
                                className="focus:outline-none focus:shadow-[var(--m3-focus-halo)]"
                                style={{ width: '40px', textAlign: 'center', fontSize: 'var(--text-body-regular-sm)', padding: '4px 6px', border: '1px solid var(--m3-outline)', borderRadius: 'var(--m3-shape-xs)', background: 'var(--m3-surface-container-lowest)', color: 'var(--m3-on-surface)' }}
                            />
                        </div>
                        <div className="hot-calendar-footer">
                            <button
                                type="button"
                                className="hot-calendar-footer-btn hot-calendar-clear-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setTextValue('');
                                    setSelectedDate(null);
                                    setHours(0);
                                    setMinutes(0);
                                    setShowPopup(false);
                                    onSave('', true);
                                }}
                            >
                                {t('ui.dateTimePicker.clearButton', 'Clear')}
                            </button>
                            <button
                                type="button"
                                className="hot-calendar-footer-btn hot-calendar-today-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const now = new Date();
                                    setSelectedDate(now);
                                    setHours(now.getHours());
                                    setMinutes(now.getMinutes());
                                    const formatted = formatDateTime(now, now.getHours(), now.getMinutes());
                                    setTextValue(formatted);
                                    textValueRef.current = formatted;
                                    setShowPopup(false);
                                    onSave(formatted, true);
                                }}
                            >
                                {t('ui.dateTimePicker.nowButton', 'Now')}
                            </button>
                            <button
                                type="button"
                                className="hot-calendar-footer-btn hot-calendar-today-btn"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleConfirm();
                                }}
                            >
                                {t('ui.dateTimePicker.confirmButton', 'Confirm')}
                            </button>
                        </div>
                    </div>
                </EditorPortal>
            )}
        </>
    );
};

// Factory function for creating a datetime editor for DynamicTable columns
export function createDateTimeEditor(): (
    value: any,
    onChange: (v: any) => void,
    onSave: (v?: any, clearEditing?: boolean) => void,
    onCancel: () => void,
    rowData: any,
    col: any,
    rowIndex: number,
    colIndex: number
) => React.ReactNode {
    // Marked so coerceCellValue keeps the time on a `type: 'date'` column edited through it.
    return markPickerEditor(markDateTimeEditor((value: any, onChange: (v: any) => void, onSave: (v?: any, clearEditing?: boolean) => void, onCancel: () => void, _rowData: any, col: any, _rowIndex: number, _colIndex: number) => (
        <DateTimeEditor
            value={value}
            onChange={onChange}
            onSave={onSave}
            onCancel={onCancel}
            col={col}
        />
    )));
}

// DROPDOWN EDITOR with Custom Popup
export const DropdownEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    col,
    inputRef
}) => {
    const t = useT();
    const options = col.source || [];
    // Opens on the current choice: its LABEL in the box (the raw value read as a code — "true",
    // an id) and the list highlighted on it, so Enter keeps it and the arrows move from it.
    const currentIndex = options.findIndex((opt: any) => String(typeof opt === 'string' ? opt : opt.value) === String(value ?? ''));
    const currentOption = currentIndex >= 0 ? options[currentIndex] : null;
    const [showDropdown, setShowDropdown] = useState(true);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 0, openAbove: false });
    const [textValue, setTextValue] = useState(currentOption ? String(typeof currentOption === 'string' ? currentOption : currentOption.label) : String(value ?? ''));
    const [filteredOptions, setFilteredOptions] = useState(options); // Start with ALL options
    const [highlightedIndex, setHighlightedIndex] = useState(Math.max(0, currentIndex));
    const [hasUserTyped, setHasUserTyped] = useState(false); // Track if user has typed

    const cellRef = useRef<HTMLTextAreaElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const isClickingDropdownRef = useRef(false);
    // GEPARD-1131 (p37 / p38, p3T #112232): a click on the cell already opened this list; the person then pressed Enter
    // "to open it" — and Enter took the current choice and moved the editor to the row BELOW, so the choice they made
    // next landed in the wrong line. The first Enter on a list a click opened, before anything was chosen or typed,
    // keeps the list open on this cell. Opened by Enter (the keyboard), Enter keeps the choice and moves down, as before.
    const store = React.useContext(CellStoreContext);
    const enterSwallowedRef = useRef(store?.getEditingVia?.() !== 'pointer');
    // A real choice in this list: an arrow, an option pointed at, or letters typed (p3R #112289). Only then does Tab take
    // the highlighted option; untouched, the highlight sits on the FIRST option of an empty cell (or of a value not in the
    // list) and Tab must keep the cell as it was.
    const chosenRef = useRef(false);
    const markChosen = () => { enterSwallowedRef.current = true; chosenRef.current = true; };

    /** The option a key takes: the highlighted one while the list shows something, else none. */
    const highlighted = () => (showDropdown && filteredOptions.length > 0 ? filteredOptions[highlightedIndex] : undefined);
    const take = (option: any) => {
        const selectedValue = typeof option === 'string' ? option : option.value;
        setTextValue(selectedValue);
        setShowDropdown(false);
        onChange(selectedValue);
        // Save without clearing - navigation hook will handle it
        onSave(selectedValue, false);
    };

    // Typed text is only a filter: it commits as the option it names (by value
    // or, case-insensitively, by label), '' clears, anything else is dropped.
    // Saving raw text sent e.g. "No" for a boolean column — the API refused it
    // or the cell was cleared.
    const commitTyped = (raw: string, clearEditing: boolean) => {
        const text = raw.trim();
        if (text === '') {
            onSave('', clearEditing);
            return;
        }
        const match = options.find((opt: any) => {
            const optValue = typeof opt === 'string' ? opt : opt.value;
            const optLabel = typeof opt === 'string' ? opt : opt.label;
            return String(optValue) === text || String(optLabel).toLowerCase() === text.toLowerCase();
        });
        if (match) onSave(typeof match === 'string' ? match : match.value, clearEditing);
        else onCancel();
    };

    useEffect(() => {
        if (cellRef.current) {
            const pos = calculatePopupPosition(cellRef);
            setPosition(pos);
        }

        // Update position on scroll/resize
        const updatePosition = () => {
            if (cellRef.current && showDropdown) {
                const pos = calculatePopupPosition(cellRef);
                setPosition(pos);
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [showDropdown]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            const isOutsideCell = cellRef.current && !cellRef.current.contains(e.target as Node);
            const isOutsideDropdown = !dropdownRef.current || !dropdownRef.current.contains(e.target as Node);

            if (isOutsideCell && isOutsideDropdown) {
                setShowDropdown(false);
                commitTyped(textValue, true);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onSave, textValue]);

    // Filter options ONLY when user has typed
    useEffect(() => {
        if (!hasUserTyped) {
            // On initial open, show all options
            setFilteredOptions(options);
            return;
        }

        // User has typed, now filter
        const filterText = textValue.toLowerCase();
        const filtered = options.filter((opt: any) => {
            const label = typeof opt === 'string' ? opt : opt.label;
            return label.toLowerCase().includes(filterText);
        });
        setFilteredOptions(filtered);
        setHighlightedIndex(0);
    }, [textValue, options, hasUserTyped]);

    // Scroll highlighted option into view
    useEffect(() => {
        if (dropdownRef.current && showDropdown) {
            const highlighted = dropdownRef.current.children[highlightedIndex] as HTMLElement | undefined;
            if (highlighted) {
                highlighted.scrollIntoView({ block: 'nearest' });
            }
        }
    }, [highlightedIndex, showDropdown]);

    const handleOptionClick = (option: any) => {
        const selectedValue = typeof option === 'string' ? option : option.value;

        // Update local state
        setTextValue(selectedValue);
        setShowDropdown(false);

        // Update parent state
        onChange(selectedValue);

        // Save immediately with the selected value (clear editing since option was clicked)
        onSave(selectedValue, true);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey && !enterSwallowedRef.current && !hasUserTyped) {
            // The list a click opened: this Enter "opens" it — it is open already, on this cell. Nothing moves.
            e.preventDefault();
            e.stopPropagation();
            // Only this once — and no choice: Tab after it still keeps an empty cell empty (p3R #112289).
            enterSwallowedRef.current = true;
            setShowDropdown(true);
            return;
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            // If dropdown is showing and has filtered options, select highlighted
            const selected = highlighted();
            if (selected !== undefined) {
                take(selected);
            } else {
                // Save without clearing editing - navigation hook will handle clearing
                setShowDropdown(false);
                commitTyped(textValue, false);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setShowDropdown(false);
            onCancel();
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            markChosen();
            setShowDropdown(true);
            setHighlightedIndex(prev =>
                prev < filteredOptions.length - 1 ? prev + 1 : prev
            );
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            markChosen();
            setShowDropdown(true);
            setHighlightedIndex(prev => prev > 0 ? prev - 1 : 0);
        } else if (e.key === 'Tab') {
            // GEPARD-1131: Tab takes what the list shows highlighted — the option reached with the arrows or the one the
            // typed letters left ('P' → PLN) — as Enter does; before, only an exact typed value was kept and 'PLN' chosen
            // with the arrows (or 'P' typed) was lost. Save without clearing editing - navigation hook will handle it.
            // Nothing chosen (an empty cell, a value not in the list, text typed and cleared): the typed text, as before.
            const selected = chosenRef.current ? highlighted() : undefined;
            if (selected !== undefined) take(selected);
            else {
                setShowDropdown(false);
                commitTyped(textValue, false);
            }
        }
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        setTextValue(val);
        onChange(val);
        setShowDropdown(true);
        setHasUserTyped(true); // Mark that user has typed
        // Letters typed are a choice (Tab takes what they leave highlighted); text cleared is none.
        chosenRef.current = val.trim() !== '';
    };

    return (
        <>
            <textarea
                ref={(el) => {
                    cellRef.current = el;
                    if (inputRef) {
                        (inputRef as React.MutableRefObject<any>).current = el;
                    }
                }}
                value={textValue}
                onChange={handleTextChange}
                onKeyDown={handleKeyDown}
                onBlur={() => {
                    // Only save if not clicking on dropdown
                    if (!isClickingDropdownRef.current) {
                        commitTyped(textValue, true);
                    }
                }}
                className="hot-cell-editor hot-dropdown-editor"
                // Opened on the current choice: Cell selects it, so typing replaces it (GEPARD-1131).
                data-select-all-on-open={currentOption ? 'true' : undefined}
                placeholder={t('dynamicTable.dropdown.typeToFilter', 'Type to filter...')}
            />

            {showDropdown && filteredOptions.length > 0 && (
                <EditorPortal>
                    <div
                        ref={(el) => { (dropdownRef as React.MutableRefObject<HTMLDivElement | null>).current = el; keepInViewport(el); }}
                        className="hot-editor-popup hot-dropdown-popup"
                        style={{
                            position: 'fixed',
                            top: `${position.top}px`,
                            left: `${position.left}px`,
                            width: `${position.width}px`,
                            maxHeight: `${POPUP_MAX_HEIGHT}px`,
                            overflowY: 'auto',
                            zIndex: 10000,
                            ...(position.openAbove ? { transform: 'translateY(-100%)' } : {}),
                        }}
                        onMouseDown={() => {
                            isClickingDropdownRef.current = true;
                        }}
                        onMouseUp={() => {
                            isClickingDropdownRef.current = false;
                        }}
                    >
                        {filteredOptions.map((option: any, index: number) => {
                            const optValue = typeof option === 'string' ? option : option.value;
                            const optLabel = typeof option === 'string' ? option : option.label;

                            return (
                                <div
                                    key={index}
                                    className={`hot-dropdown-option ${index === highlightedIndex ? 'highlighted' : ''}`}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        isClickingDropdownRef.current = true;
                                        handleOptionClick(option);
                                    }}
                                    // A pointed-at option is a choice: Enter then takes it (GEPARD-1131).
                                    onMouseEnter={() => { markChosen(); setHighlightedIndex(index); }}
                                >
                                    {optLabel}
                                </div>
                            );
                        })}
                    </div>
                </EditorPortal>
            )}
        </>
    );
};

// STATIC MULTI-SELECT EDITOR - Multiple selection from static options
export const StaticMultiSelectEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    col,
    inputRef
}) => {
    const options = col.source || [];
    const [showDropdown, setShowDropdown] = useState(true);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 0, openAbove: false });
    const [selectedValues, setSelectedValues] = useState<string[]>(() => {
        return Array.isArray(value) ? value : [];
    });
    const [highlightedIndex, setHighlightedIndex] = useState(0);

    const cellRef = useRef<HTMLDivElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const isClickingDropdownRef = useRef(false);
    const selectedValuesRef = useRef<string[]>(selectedValues);

    // Keep ref in sync for click-outside handler
    useEffect(() => {
        selectedValuesRef.current = selectedValues;
    }, [selectedValues]);

    // Auto-focus the cell div on mount (with setTimeout like MultiSelectEntitySearchEditor)
    useEffect(() => {
        setTimeout(() => cellRef.current?.focus(), 0);
    }, []);

    // Position calculation
    useEffect(() => {
        if (cellRef.current) {
            const pos = calculatePopupPosition(cellRef);
            setPosition(pos);
        }

        const updatePosition = () => {
            if (cellRef.current && showDropdown) {
                const pos = calculatePopupPosition(cellRef);
                setPosition(pos);
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [showDropdown]);

    // Click-outside handler (like MultiSelectEntitySearchEditor - uses isClickingDropdownRef pattern)
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            // Skip if clicking on dropdown - the dropdown's onMouseDown will handle selection
            if (isClickingDropdownRef.current) return;

            const isOutsideCell = cellRef.current && !cellRef.current.contains(e.target as Node);
            const isOutsideDropdown = !dropdownRef.current || !dropdownRef.current.contains(e.target as Node);

            if (isOutsideCell && isOutsideDropdown) {
                setShowDropdown(false);
                onSave(selectedValuesRef.current, true);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onSave]);

    // Scroll highlighted into view
    useEffect(() => {
        if (dropdownRef.current && showDropdown) {
            const highlighted = dropdownRef.current.children[highlightedIndex] as HTMLElement | undefined;
            if (highlighted) {
                highlighted.scrollIntoView({ block: 'nearest' });
            }
        }
    }, [highlightedIndex, showDropdown]);

    const handleToggle = (optValue: string) => {
        const newValues = selectedValues.includes(optValue)
            ? selectedValues.filter(v => v !== optValue)
            : [...selectedValues, optValue];
        setSelectedValues(newValues);
        onChange(newValues);
        // Don't close dropdown - allow multiple selections
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            if (showDropdown && options.length > 0) {
                e.stopPropagation();
                const opt = options[highlightedIndex];
                const optValue = typeof opt === 'string' ? opt : opt.value;
                handleToggle(optValue);
            } else {
                setShowDropdown(false);
                onSave(selectedValuesRef.current, false);
            }
        } else if (e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (showDropdown && options.length > 0) {
                const opt = options[highlightedIndex];
                const optValue = typeof opt === 'string' ? opt : opt.value;
                handleToggle(optValue);
            }
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIndex(prev => prev < options.length - 1 ? prev + 1 : prev);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIndex(prev => prev > 0 ? prev - 1 : 0);
        } else if (e.key === 'Tab') {
            setShowDropdown(false);
            onSave(selectedValuesRef.current, false);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setShowDropdown(false);
            onCancel();
        }
    };

    const selectedLabels = options
        .filter((opt: any) => {
            const optValue = typeof opt === 'string' ? opt : opt.value;
            return selectedValues.includes(optValue);
        })
        .map((opt: any) => typeof opt === 'string' ? opt : opt.label)
        .join(', ');

    return (
        <>
            <div
                ref={(el) => {
                    cellRef.current = el;
                    if (inputRef) {
                        (inputRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                    }
                }}
                className="hot-cell-editor hot-multiselect-editor"
                tabIndex={0}
                onKeyDown={handleKeyDown}
                onBlur={() => {
                    // EMPTY - Don't save on blur, click-outside handles it (like MultiSelectEntitySearchEditor)
                }}
            >
                <span className="truncate text-body-regular-sm">
                    {selectedLabels || 'Select...'}
                </span>
            </div>

            {showDropdown && options.length > 0 && (
                <EditorPortal>
                    <div
                        ref={(el) => { (dropdownRef as React.MutableRefObject<HTMLDivElement | null>).current = el; keepInViewport(el); }}
                        className="hot-editor-popup hot-multiselect-popup"
                        style={{
                            position: 'fixed',
                            top: `${position.top}px`,
                            left: `${position.left}px`,
                            width: `${Math.max(position.width, 160)}px`,
                            maxHeight: `${POPUP_MAX_HEIGHT}px`,
                            overflowY: 'auto',
                            zIndex: 10000,
                            pointerEvents: 'auto',
                            ...(position.openAbove ? { transform: 'translateY(-100%)' } : {}),
                        }}
                        onMouseDown={() => {
                            isClickingDropdownRef.current = true;
                        }}
                        onMouseUp={() => {
                            isClickingDropdownRef.current = false;
                        }}
                    >
                        {options.map((option: any, index: number) => {
                            const optValue = typeof option === 'string' ? option : option.value;
                            const optLabel = typeof option === 'string' ? option : option.label;
                            const isSelected = selectedValues.includes(optValue);
                            const isHighlighted = index === highlightedIndex;

                            return (
                                <div
                                    key={optValue}
                                    className={`hot-multiselect-option ${isHighlighted ? 'highlighted' : ''} ${isSelected ? 'selected' : ''}`}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        isClickingDropdownRef.current = true;
                                        handleToggle(optValue);
                                    }}
                                    onMouseUp={() => {
                                        isClickingDropdownRef.current = false;
                                    }}
                                    onMouseEnter={() => setHighlightedIndex(index)}
                                >
                                    <span className="truncate">{optLabel}</span>
                                    {isSelected && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
                                </div>
                            );
                        })}
                    </div>
                </EditorPortal>
            )}
        </>
    );
};

// BOOLEAN EDITOR
export const BooleanEditor: React.FC<BaseEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    inputRef
}) => {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const newValue = e.target.checked;
        onChange(newValue);
        onSave(newValue, true);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            // Toggle value and save without clearing - navigation hook will handle it
            const newValue = !value;
            onChange(newValue);
            onSave(newValue, false);
        } else if (e.key === ' ') {
            // Space just toggles, doesn't navigate
            e.preventDefault();
            const newValue = !value;
            onChange(newValue);
            onSave(newValue, true);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
        } else if (e.key === 'Tab') {
            // Save current value without clearing - navigation hook will handle it
            onSave(value, false);
        }
    };

    return (
        <div
            className="hot-cell-editor hot-boolean-editor-wrapper"
            onMouseDown={(e) => {
                e.stopPropagation();
            }}
        >
            <input
                ref={inputRef as React.RefObject<HTMLInputElement>}
                type="checkbox"
                checked={Boolean(value)}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
                className="hot-boolean-editor"
            />
        </div>
    );
};

// Types for EntitySearchEditor
export type SearchResult = {
    entityId: string;
    recordId: string;
    presenter: {
        title: string;
        subtitle?: string;
        icon?: string;
        badge?: string;
    };
    fields?: Record<string, unknown>;
};

export type SelectedItem = {
    id: string;
    label: string;
    [key: string]: unknown;
};

export type EntitySearchEditorConfig = {
    entityType: string;
    extractValue: (result: SearchResult) => string;
    extractLabel: (result: SearchResult) => string;
    extractItem?: (result: SearchResult) => SelectedItem;
    formatOption?: (result: SearchResult) => {
        primary: string;
        secondary?: string;
    };
    placeholder?: string;
    minQueryLength?: number;
    debounceMs?: number;
    noResultsText?: string;
    searchingText?: string;
    searchUrl?: string;
    searchStrategy?: string;
    searchLimit?: number;
    maxItems?: number;
};

interface EntitySearchEditorProps extends Omit<BaseEditorProps, 'value' | 'onChange' | 'onSave'> {
    value: SelectedItem[] | string[] | null | undefined;
    onChange: (newValue: SelectedItem[]) => void;
    onSave: (newValue?: SelectedItem[], clearEditing?: boolean) => void;
    config: EntitySearchEditorConfig;
}

function normalizeValue(value: SelectedItem[] | string[] | null | undefined): SelectedItem[] {
    if (!value || !Array.isArray(value)) return [];
    if (value.length > 0 && typeof value[0] === 'string') {
        return (value as string[]).map(id => ({ id, label: id }));
    }
    return value as SelectedItem[];
}

function defaultFormatOption(result: SearchResult): { primary: string; secondary?: string } {
    return {
        primary: result.presenter.title,
        secondary: result.presenter.subtitle,
    };
}

// MULTI-SELECT ENTITY SEARCH EDITOR - Multi-select with async search (follows DateEditor pattern)
export const MultiSelectEntitySearchEditor: React.FC<EntitySearchEditorProps> = ({
    value,
    onChange,
    onSave,
    onCancel,
    config,
    inputRef,
}) => {
    const {
        entityType,
        extractValue,
        extractLabel,
        extractItem,
        formatOption = defaultFormatOption,
        placeholder = 'Search...',
        minQueryLength = 2,
        debounceMs = 300,
        noResultsText = 'No results found',
        searchingText = 'Searching...',
        searchUrl = '/api/search/search',
        /**
         * `'fulltext'`, NOT `'meilisearch'`.
         *
         * The search module's valid strategy ids are `'tokens' | 'vector' |
         * 'fulltext'`, and the Meilisearch driver registers under `fulltext`
         * (`@open-mercato/search/src/fulltext/drivers`). `strategies=meilisearch`
         * matches NO strategy, so these call sites silently fell through to hashed
         * token search — which returns results, which is why nobody caught it.
         * `LocationSearchInput` always had it right.
         */
        searchStrategy = 'fulltext',
        searchLimit = 20,
        maxItems,
    } = config;

    const [selected, setSelected] = useState<SelectedItem[]>(() => normalizeValue(value));
    const [showDropdown, setShowDropdown] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 0, openAbove: false });

    const cellRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const isClickingDropdownRef = useRef(false);

    // Keep ref in sync for click-outside handler (like DateEditor's textValueRef pattern)
    const selectedRef = useRef<SelectedItem[]>(selected);
    useEffect(() => {
        selectedRef.current = selected;
    }, [selected]);

    // Focus textarea on mount
    useEffect(() => {
        setTimeout(() => textareaRef.current?.focus(), 0);
    }, []);

    // Debounce search query
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedQuery(searchQuery);
        }, debounceMs);
        return () => clearTimeout(timer);
    }, [searchQuery, debounceMs]);

    // Fetch results from search API
    useEffect(() => {
        if (debouncedQuery.length < minQueryLength) {
            setResults([]);
            return;
        }

        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;

        const fetchResults = async () => {
            setIsLoading(true);
            try {
                const params = new URLSearchParams({
                    q: debouncedQuery,
                    strategies: searchStrategy,
                    entityTypes: entityType,
                    limit: String(searchLimit),
                });

                // `apiCall`, never a raw `fetch`: it injects the scoped request
                // headers every other call in the grid carries, and redirects to
                // the session-refresh route on a 401. With a bare fetch an expired
                // session threw here, the catch logged and cleared the list, and
                // the dropdown sat on "no results" forever instead of sending the
                // user to re-auth. The AbortController signal passes through the
                // `init` argument unchanged.
                const { ok, result } = await apiCall<{ results?: unknown[] }>(
                    `${searchUrl}?${params.toString()}`,
                    { signal: controller.signal },
                );

                if (!ok) throw new Error('Search failed');

                setResults((result?.results as any[]) || []);
                setHighlightedIndex(0);
            } catch (error) {
                if ((error as Error).name !== 'AbortError') {
                    console.error('Entity search error:', error);
                    setResults([]);
                }
            } finally {
                setIsLoading(false);
            }
        };

        fetchResults();
        return () => controller.abort();
    }, [debouncedQuery, entityType, minQueryLength, searchUrl, searchStrategy, searchLimit]);

    // Filter out already selected items
    const selectedIds = new Set(selected.map(s => s.id));
    const filteredResults = results.filter(r => !selectedIds.has(extractValue(r)));

    // Calculate position (like DateEditor)
    useEffect(() => {
        if (cellRef.current) {
            const pos = calculatePopupPosition(cellRef);
            setPosition(pos);
        }

        const updatePosition = () => {
            if (cellRef.current && showDropdown) {
                const pos = calculatePopupPosition(cellRef);
                setPosition(pos);
            }
        };

        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [showDropdown]);

    // Click-outside handler (like DropdownEditor - uses isClickingDropdownRef pattern)
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            // Skip if clicking on dropdown - the dropdown's onMouseDown will handle selection
            if (isClickingDropdownRef.current) return;

            const target = e.target as Node;
            const isOutsideCell = cellRef.current && !cellRef.current.contains(target);
            const isOutsideDropdown = !dropdownRef.current || !dropdownRef.current.contains(target);

            if (isOutsideCell && isOutsideDropdown) {
                setShowDropdown(false);
                onSave(selectedRef.current, true);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onSave]);

    const handleSelectItem = (result: SearchResult) => {
        if (maxItems && selected.length >= maxItems) return;

        const newItem: SelectedItem = extractItem
            ? extractItem(result)
            : { id: extractValue(result), label: extractLabel(result) };

        const newSelected = [...selected, newItem];
        setSelected(newSelected);
        onChange(newSelected);
        setSearchQuery('');
        setResults([]);
        textareaRef.current?.focus();
    };

    const handleRemoveItem = (id: string) => {
        const newSelected = selected.filter(s => s.id !== id);
        setSelected(newSelected);
        onChange(newSelected);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (filteredResults.length > 0 && highlightedIndex < filteredResults.length) {
                handleSelectItem(filteredResults[highlightedIndex]);
            } else if (searchQuery === '') {
                setShowDropdown(false);
                onSave(selectedRef.current, false);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setShowDropdown(false);
            onCancel();
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIndex(prev =>
                prev < filteredResults.length - 1 ? prev + 1 : prev
            );
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIndex(prev => prev > 0 ? prev - 1 : 0);
        } else if (e.key === 'Backspace' && searchQuery === '' && selected.length > 0) {
            const newSelected = selected.slice(0, -1);
            setSelected(newSelected);
            onChange(newSelected);
        } else if (e.key === 'Tab') {
            setShowDropdown(false);
            onSave(selectedRef.current, false);
        }
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setSearchQuery(e.target.value);
    };

    const showResults = searchQuery.length >= minQueryLength || isLoading;

    return (
        <>
            {/* Cell content: textarea only for typing search query */}
            <div
                ref={cellRef}
                className="hot-cell-editor flex items-center min-h-[28px] px-1 py-0.5"
            >
                <textarea
                    ref={(el) => {
                        textareaRef.current = el;
                        if (inputRef) {
                            (inputRef as React.MutableRefObject<any>).current = el;
                        }
                    }}
                    value={searchQuery}
                    onChange={handleTextChange}
                    onKeyDown={handleKeyDown}
                    onBlur={() => {
                        // EMPTY - Don't save on blur, click-outside handles it (like DateEditor)
                    }}
                    placeholder={placeholder}
                    className="flex-1 min-w-[60px] outline-none bg-transparent text-body-regular-sm resize-none"
                    style={{ border: 'none', height: '20px' }}
                    rows={1}
                />
            </div>

            {/* Dropdown with selected items at top + search results */}
            {showDropdown && (
                <EditorPortal>
                    <div
                        ref={(el) => { (dropdownRef as React.MutableRefObject<HTMLDivElement | null>).current = el; keepInViewport(el); }}
                        className="hot-editor-popup hot-dropdown-popup"
                        style={{
                            position: 'fixed',
                            top: `${position.top}px`,
                            left: `${position.left}px`,
                            width: `${Math.max(position.width, 280)}px`,
                            maxHeight: `${POPUP_MAX_HEIGHT}px`,
                            overflowY: 'auto',
                            zIndex: 10000,
                            pointerEvents: 'auto',
                            ...(position.openAbove ? { transform: 'translateY(-100%)' } : {}),
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            isClickingDropdownRef.current = true;
                        }}
                        onMouseUp={() => {
                            isClickingDropdownRef.current = false;
                        }}
                    >
                        {/* Selected items at top of dropdown */}
                        {selected.length > 0 && (
                            <div className="flex flex-wrap gap-1 px-3 py-2 border-b border-m3-outline-variant bg-m3-surface-container-low">
                                {selected.map((item) => {
                                    // Fallback: label > locode > name > id
                                    const itemAny = item as SelectedItem & { locode?: string; name?: string };
                                    const displayLabel = item.label || itemAny.locode || itemAny.name || item.id;
                                    return (
                                    <span
                                        key={item.id}
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-m3-secondary-container text-m3-on-secondary-container rounded-m3-full text-body-regular-xs"
                                    >
                                        {displayLabel}
                                        <button
                                            type="button"
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                handleRemoveItem(item.id);
                                            }}
                                            className="hover:bg-m3-state-layer-pressed rounded-m3-full p-0.5"
                                            style={{ cursor: 'pointer' }}
                                        >
                                            ×
                                        </button>
                                    </span>
                                    );
                                })}
                            </div>
                        )}

                        {isLoading ? (
                            <div className="flex items-center gap-2 px-3 py-2 text-body-regular-sm text-m3-on-surface-variant">
                                <span className="animate-spin">⏳</span>
                                {searchingText}
                            </div>
                        ) : showResults && filteredResults.length === 0 ? (
                            <div className="px-3 py-2 text-body-regular-sm text-m3-on-surface-variant">
                                {noResultsText}
                            </div>
                        ) : showResults ? (
                            filteredResults.map((result, index) => {
                                const { primary, secondary } = formatOption(result);
                                const isHighlighted = index === highlightedIndex;

                                return (
                                    <div
                                        key={result.recordId}
                                        className={`flex items-center gap-2 px-3 py-2 ${
                                            isHighlighted ? 'bg-m3-state-layer-hover' : 'hover:bg-m3-state-layer-hover'
                                        }`}
                                        style={{ cursor: 'pointer' }}
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleSelectItem(result);
                                        }}
                                        onMouseEnter={() => setHighlightedIndex(index)}
                                    >
                                        <div className="flex-1 min-w-0">
                                            <div className="text-body-medium-sm font-medium truncate">{primary}</div>
                                            {secondary && (
                                                <div className="text-body-regular-xs text-m3-on-surface-variant truncate">{secondary}</div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })
                        ) : (
                            <div className="px-3 py-2 text-body-regular-sm text-m3-on-surface-variant">
                                Type to search...
                            </div>
                        )}
                    </div>
                </EditorPortal>
            )}
        </>
    );
};

// Factory function to create MultiSelectEntitySearchEditor
export function createMultiSelectEntitySearchEditor(config: EntitySearchEditorConfig) {
    return markPickerEditor((
        value: unknown,
        onChange: (v: unknown) => void,
        onSave: (v?: unknown, clearEditing?: boolean) => void,
        onCancel: () => void,
    ) => (
        <MultiSelectEntitySearchEditor
            config={config}
            value={value as SelectedItem[] | string[] | null | undefined}
            onChange={(newValue) => onChange(newValue)}
            onSave={(newValue, clearEditing) => onSave(newValue, clearEditing)}
            onCancel={onCancel}
            col={{}}
        />
    ));
}

// EDITOR FACTORY
export const getCellEditor = (
    col: any,
    value: any,
    onChange: (newValue: any) => void,
    onSave: (newValue?: any, clearEditing?: boolean) => void,
    onCancel: () => void,
    rowData: any,
    rowIndex: number,
    colIndex: number,
    inputRef?: React.RefObject<any>
): React.ReactNode => {

    // 0. Read-only for this ROW (0.14.35): no editor at all, not even a custom one.
    if (typeof col.readOnly === 'function' && isCellReadOnly(col, rowData, rowIndex)) {
        return null;
    }

    // 1. Custom editor provided
    if (col.editor) {
        return col.editor(value, onChange, onSave, onCancel, rowData, col, rowIndex, colIndex);
    }

    // 2. Read-only check (the whole column)
    if (col.readOnly === true) {
        return null;
    }

    // 3. Type-based default editors
    switch (col.type) {
        case 'numeric':
            return <NumericEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'date':
            return <DateEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'datetime':
            return <DateTimeEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'dropdown':
            return <DropdownEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'multiselect':
            return <StaticMultiSelectEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'boolean':
            return <BooleanEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;

        case 'text':
        default:
            return <TextEditor
                value={value}
                onChange={onChange}
                onSave={onSave}
                onCancel={onCancel}
                col={col}
                inputRef={inputRef}
            />;
    }
};
