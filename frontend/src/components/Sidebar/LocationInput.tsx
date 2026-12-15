import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { searchLocations } from "../../api/client";
import type { LocationPoint } from "../../types/routing";

interface LocationInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  selectedPoint: LocationPoint | null;
  onChangeText: (text: string) => void;
  onSelectPoint: (point: LocationPoint) => void;
  compact?: boolean;
}

export function LocationInput({
  id,
  label,
  placeholder,
  value,
  selectedPoint,
  onChangeText,
  onSelectPoint,
  compact = false,
}: LocationInputProps) {
  const [suggestions, setSuggestions] = useState<LocationPoint[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed.length < 2 || (selectedPoint && selectedPoint.label === value)) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const results = await searchLocations(trimmed, controller.signal);
        setSuggestions(results);
        setIsOpen(results.length > 0);
        setActiveIndex(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSuggestions([]);
        }
      } finally {
        setIsLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, selectedPoint]);

  function handleSelect(point: LocationPoint) {
    onSelectPoint(point);
    setSuggestions([]);
    setIsOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev <= 0 ? suggestions.length - 1 : prev - 1
      );
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      {!compact && (
        <label
          htmlFor={id}
          className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <input
          id={id}
          aria-label={label}
          type="text"
          value={value}
          onChange={(e) => {
            onChangeText(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full bg-slate-950/80 border border-slate-700/70 rounded-lg px-3 pr-8 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-400 transition"
        />
        {isLoading && (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400 absolute right-2.5" />
        )}
      </div>

      {isOpen && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-50 mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg shadow-2xl max-h-52 overflow-y-auto divide-y divide-slate-800/80"
        >
          {suggestions.map((pt, idx) => (
            <li
              key={`${pt.label}-${pt.lat}-${pt.lng}`}
              role="option"
              aria-selected={idx === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect(pt);
              }}
              className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2 transition ${
                idx === activeIndex
                  ? "bg-teal-500/20 text-teal-100"
                  : "text-slate-200 hover:bg-slate-800"
              }`}
            >
              <span className="truncate">{pt.label}</span>
              <span className="text-[10px] text-slate-500 shrink-0 font-mono tabular-nums">
                {pt.lat.toFixed(2)}, {pt.lng.toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
