"use client";

import { Children, Fragment, isValidElement, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sortOptionsByLabel, withChoice } from "../lib/selectOptions";

function optionLabel(children) {
  if (children == null || typeof children === "boolean") return "";
  if (Array.isArray(children)) return children.map((item) => optionLabel(item)).join("");
  if (typeof children === "string" || typeof children === "number") return String(children).trim();
  return "";
}

function isOption(node) {
  return isValidElement(node) && String(node.type).toLowerCase() === "option";
}

function readOptionElement(node) {
  const props = node.props || {};
  const hasValue = Object.prototype.hasOwnProperty.call(props, "value");
  const label = optionLabel(props.children);
  if (hasValue && props.value === "") {
    return { kind: "empty", value: "", label: label || "Select" };
  }
  const value = hasValue ? String(props.value) : label;
  if (!value) return null;
  return { kind: "item", value, label: label || value };
}

function visitOptions(node, empty, items) {
  if (node == null || typeof node === "boolean") return;
  if (Array.isArray(node)) {
    node.forEach((child) => visitOptions(child, empty, items));
    return;
  }
  if (!isValidElement(node)) return;
  if (node.type === Fragment) {
    visitOptions(node.props?.children, empty, items);
    return;
  }
  if (!isOption(node)) return;
  const row = readOptionElement(node);
  if (!row) return;
  if (row.kind === "empty") empty.push({ value: row.value, label: row.label });
  else items.push({ value: row.value, label: row.label });
}

export function collectOptions(children, currentValue) {
  const empty = [];
  const items = [];
  Children.forEach(children, (child) => visitOptions(child, empty, items));
  const value = currentValue == null ? "" : String(currentValue);
  let options = sortOptionsByLabel(items);
  options = withChoice(options, value);
  return {
    placeholder: empty[0]?.label || "Select",
    options,
  };
}

function optionsFromRows(rows, currentValue, placeholder = "Select") {
  const value = currentValue == null ? "" : String(currentValue);
  return {
    placeholder,
    options: withChoice(sortOptionsByLabel(rows || []), value),
  };
}

function SearchSelect({ value, onChange, disabled, options, placeholder, "aria-label": ariaLabel, className = "" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState(null);
  const root = useRef(null);
  const panel = useRef(null);
  const current = value == null ? "" : String(value);
  const picked = options.find((row) => row.value === current);
  const label = picked?.label || (current ? current : "");
  const q = query.trim().toLowerCase();
  const filtered = !q
    ? options
    : options.filter((row) => row.label.toLowerCase().includes(q) || row.value.toLowerCase().includes(q));
  const placeholderLabel = String(placeholder || "").trim();
  const placeholderDuplicatesOption = Boolean(
    placeholderLabel
    && options.some((row) => String(row.label || "").trim().toLowerCase() === placeholderLabel.toLowerCase()),
  );
  const showEmptyChoice = Boolean(placeholderLabel) && !q && !current && !placeholderDuplicatesOption;

  function placePanel() {
    if (!root.current) return;
    const rect = root.current.getBoundingClientRect();
    setCoords({
      top: rect.bottom + 2,
      left: rect.left,
      width: Math.max(rect.width, 200),
    });
  }

  useEffect(() => {
    if (!open) return undefined;
    placePanel();
    const onLayout = () => placePanel();
    window.addEventListener("resize", onLayout);
    window.addEventListener("scroll", onLayout, true);
    const onDoc = (event) => {
      const target = event.target;
      if (root.current?.contains(target)) return;
      if (panel.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.removeEventListener("resize", onLayout);
      window.removeEventListener("scroll", onLayout, true);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  function pick(next) {
    if (disabled) return;
    const val = next == null ? "" : String(next);
    onChange?.({ target: { value: val } });
    setOpen(false);
    setQuery("");
  }

  const panelContent = open && coords ? (
    <div
      ref={panel}
      className="search-select-panel search-select-panel--portal"
      style={{ position: "fixed", top: coords.top, left: coords.left, width: coords.width, zIndex: 10050 }}
    >
      <input
        className="search-select-query"
        placeholder="Search…"
        value={query}
        autoFocus
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "Enter" && filtered[0]) pick(filtered[0].value);
        }}
      />
      <ul className="search-select-list" role="listbox">
        {showEmptyChoice && (
          <li>
            <button type="button" className="active" onClick={() => pick("")}>{placeholderLabel}</button>
          </li>
        )}
        {filtered.map((row) => (
          <li key={`${row.value}-${row.label}`}>
            <button type="button" className={row.value === current ? "active" : ""} onClick={() => pick(row.value)}>{row.label}</button>
          </li>
        ))}
        {filtered.length === 0 && <li className="search-select-empty">{q ? "No match" : "No options"}</li>}
      </ul>
    </div>
  ) : null;

  return (
    <div className={`search-select${open ? " open" : ""}${disabled ? " disabled" : ""} ${className}`.trim()} ref={root}>
      <button
        type="button"
        className="search-select-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((on) => {
            const next = !on;
            if (next) {
              setQuery("");
              requestAnimationFrame(() => placePanel());
            }
            return next;
          });
        }}
      >
        <span className={label ? "search-select-value" : "search-select-placeholder"}>{label || placeholder}</span>
        <span className="search-select-caret" aria-hidden="true">▾</span>
      </button>
      {typeof document !== "undefined" && panelContent && createPortal(panelContent, document.body)}
    </div>
  );
}

/** `items` = explicit { value, label }[]; otherwise legacy <option> children. */
export function Select({ value, onChange, disabled, children, items, placeholder, className, "aria-label": ariaLabel }) {
  const parsed = items
    ? optionsFromRows(items, value, placeholder)
    : collectOptions(children, value);
  return (
    <SearchSelect
      value={value}
      onChange={onChange}
      disabled={disabled}
      options={parsed.options}
      placeholder={placeholder || parsed.placeholder}
      aria-label={ariaLabel}
      className={className}
    />
  );
}