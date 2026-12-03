import { Select as BaseSelect } from '@base-ui/react/select';
import type { ReactNode } from 'react';

export interface SelectOption<T> {
  value: T;
  label: string;
}

export interface SelectGroup<T> {
  group: string;
  options: readonly SelectOption<T>[];
}

export type SelectEntry<T> = SelectOption<T> | SelectGroup<T>;

const isGroup = <T,>(entry: SelectEntry<T>): entry is SelectGroup<T> => 'group' in entry;

/**
 * A dropdown in Klavi's look (Base UI Select): a trigger showing the chosen
 * label, and a list (with optional group headings) that opens below it.
 * Values can be strings, numbers or null; keyboard, typeahead and focus are
 * Base UI's. Keys pressed while it's focused or open don't reach the piano or
 * the editor's shortcuts (see isTyping).
 */
export function Select<T extends string | number | null>(props: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectEntry<T>[];
  /** Names the select for screen readers when no visible label is attached. */
  ariaLabel: string;
  /** 'field' is a filled box (forms); 'bare' is text with a caret (toolbars, headers). */
  variant?: 'field' | 'bare';
  className?: string;
  disabled?: boolean;
  title?: string;
  /** Shown in the trigger instead of the chosen label. */
  display?: ReactNode;
}) {
  const flat = props.options.flatMap((e) => (isGroup(e) ? e.options : [e]));
  const items = flat.map((o) => ({ value: o.value, label: o.label }));

  return (
    <BaseSelect.Root<T> items={items} value={props.value} onValueChange={(v) => props.onChange(v as T)} disabled={props.disabled}>
      <BaseSelect.Trigger className={`sel sel-${props.variant ?? 'field'} ${props.className ?? ''}`} aria-label={props.ariaLabel} title={props.title}>
        <BaseSelect.Value className="sel-value">{props.display !== undefined ? () => props.display : undefined}</BaseSelect.Value>
        <BaseSelect.Icon className="sel-icon">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="m2 3.6 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner className="sel-positioner" sideOffset={6} alignItemWithTrigger={false} align="start" collisionPadding={10}>
          <BaseSelect.Popup className="sel-popup">
            <BaseSelect.List className="sel-list">
              {props.options.map((entry) =>
                isGroup(entry) ? (
                  <BaseSelect.Group key={entry.group} className="sel-group">
                    <BaseSelect.GroupLabel className="sel-group-label">{entry.group}</BaseSelect.GroupLabel>
                    {entry.options.map((o) => (
                      <Item key={String(o.value)} option={o} />
                    ))}
                  </BaseSelect.Group>
                ) : (
                  <Item key={String(entry.value)} option={entry} />
                ),
              )}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

function Item<T>({ option }: { option: SelectOption<T> }) {
  return (
    <BaseSelect.Item value={option.value} className="sel-item">
      <BaseSelect.ItemIndicator className="sel-check">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="m2.5 6.2 2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </BaseSelect.ItemIndicator>
      <BaseSelect.ItemText className="sel-item-text">{option.label}</BaseSelect.ItemText>
    </BaseSelect.Item>
  );
}
