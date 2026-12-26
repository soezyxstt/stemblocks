/**
 * Shared Select, Combobox and Checkbox built on @ui-sdk/react.
 * Same geometry, surface and motion across the site and Studio; no native OS popups.
 */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxItemText, ComboboxList, ComboboxTrigger,
} from "@ui-sdk/react/combobox";
import {
  Select, SelectContent, SelectItem, SelectItemIndicator, SelectItemText, SelectSeparator, SelectTrigger, SelectValue,
} from "@ui-sdk/react/select";
import { Fragment, useMemo, useState, type ReactNode } from "react";

const Chevron = () => (
  <svg className="ui-chevron" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="m4 6.25 4 4 4-4" />
  </svg>
);
const Tick = () => (
  <svg className="ui-tick-svg" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
);

export type SelectOption = {
  value: string;
  label: string;
  note?: string;
  separate?: boolean;
  disabled?: boolean;
};

export type SelectFieldProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-path"?: string;
  className?: string;
  /** Shown without the box of a field, for a toolbar */
  bare?: boolean;
  side?: "top" | "bottom";
  onOpen?: () => void;
  /** Action menu mode: keeps showing placeholder and invokes onValueChange when an option is chosen. */
  action?: boolean;
};

export function SelectField({
  value, onValueChange, options, placeholder, disabled, invalid, id, className, action, bare, side = "bottom", onOpen,
  "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy, "data-path": dataPath,
}: SelectFieldProps) {
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  return (
    <Select<string>
      value={action ? null : (value || null)}
      onValueChange={(v) => { if (typeof v === "string") onValueChange(v); }}
      itemToLabel={(v) => byValue.get(v) ?? v}
      disabled={disabled}
      modal={false}
      presentation="popover"
      onOpenChange={(o) => o && onOpen?.()}
    >
      <SelectTrigger
        id={id}
        className={bare ? className : className ? `ui-select-trigger ${className}` : "ui-select-trigger"}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={invalid || undefined}
        data-path={dataPath}
        data-action={action || undefined}
      >
        <SelectValue placeholder={placeholder} className="ui-select-value" />
        <Chevron />
      </SelectTrigger>
      <SelectContent
        className={bare ? "ui-popup ui-popup-free" : "ui-popup"}
        side={side}
        align={bare ? "end" : "start"}
        sideOffset={4}
        collisionPadding={8}
        alignItemWithTrigger={false}
      >
        {options.map((opt) => (
          <Fragment key={opt.value}>
            {opt.separate && <SelectSeparator className="ui-sep" />}
            <SelectItem value={opt.value} label={opt.label} disabled={opt.disabled} className="ui-opt">
              <span className="ui-opt-main">
                <SelectItemText className="ui-opt-label">{opt.label}</SelectItemText>
                {opt.note && <small className="ui-opt-note">{opt.note}</small>}
              </span>
              {!action && (
                <SelectItemIndicator className="ui-tick">
                  <Tick />
                </SelectItemIndicator>
              )}
            </SelectItem>
          </Fragment>
        ))}
      </SelectContent>
    </Select>
  );
}

export type ComboOption = {
  value: string;
  name?: string;
  badge?: string;
};

export type ComboFieldProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly ComboOption[];
  placeholder?: string;
  empty?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
  limit?: number;
};

export function ComboField({
  value, onValueChange, options, placeholder, empty = "No match. Press Enter to use as typed",
  disabled, id, className, limit = 80,
  "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy,
}: ComboFieldProps) {
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [box, setBox] = useState<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = filtering ? value.trim().toLowerCase() : "";
    if (!q) return options;
    const words = q.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.value} ${o.name ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [options, value, filtering]);

  const shown = filtered.length > limit ? filtered.slice(0, limit) : filtered;

  return (
    <Combobox<string>
      value={value || null}
      query={value}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setFiltering(false);
      }}
      onQueryChange={(q, details) => {
        if (details.reason === "input-change") {
          setFiltering(true);
          onValueChange(q);
        }
      }}
      onValueChange={(v) => {
        if (typeof v === "string") {
          setFiltering(false);
          onValueChange(v);
        }
      }}
      allowCustomValue
      filter={false}
      autoHighlight
      disabled={disabled}
      modal={false}
      presentation="popover"
    >
      <div ref={setBox} className={className ? `ui-combo ${className}` : "ui-combo"}>
        <ComboboxInput
          id={id}
          className="ui-combo-in"
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
        <ComboboxTrigger className="ui-combo-btn" aria-label="Toggle options">
          <Chevron />
        </ComboboxTrigger>
      </div>
      <ComboboxContent
        className="ui-popup"
        anchor={box}
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
      >
        <ComboboxList className="ui-combo-list">
          {shown.map((opt) => (
            <ComboboxItem key={opt.value} value={opt.value} label={opt.value} className="ui-opt">
              <span className="ui-opt-main">
                <ComboboxItemText className="ui-opt-code">{opt.value}</ComboboxItemText>
                {opt.name && <small className="ui-opt-note">{opt.name}</small>}
              </span>
              {opt.badge && <span className="ui-opt-mark">{opt.badge}</span>}
              <ComboboxItemIndicator className="ui-tick">
                <Tick />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
        {filtered.length > shown.length && (
          <div className="ui-more">Showing {shown.length} of {filtered.length}. Type to narrow.</div>
        )}
        <ComboboxEmpty className="ui-empty">{empty}</ComboboxEmpty>
      </ComboboxContent>
    </Combobox>
  );
}

export type CheckFieldProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  "data-path"?: string;
  className?: string;
};

export function CheckField({ checked, onCheckedChange, label, disabled, "data-path": dataPath, className }: CheckFieldProps) {
  return (
    <label className={className ? `ui-check ${className}` : "ui-check"} data-disabled={disabled || undefined}>
      <Checkbox
        checked={checked}
        disabled={disabled}
        data-path={dataPath}
        onCheckedChange={(c) => onCheckedChange(c === true)}
        className="ui-check-box"
      >
        <CheckboxIndicator className="ui-check-tick">
          <Tick />
        </CheckboxIndicator>
      </Checkbox>
      <span>{label}</span>
    </label>
  );
}
