import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { smartFilter } from '../lib/smartSearch';

export interface ClientOption {
  CODIGO: string;
  NOMBRE: string;
  DISPLAY: string;
}

interface ClientSearchSelectProps {
  clients: ClientOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}

export function ClientSearchSelect({
  clients,
  value,
  onChange,
  label,
  placeholder = 'Buscar cliente por nombre o clave...',
}: ClientSearchSelectProps) {
  const inputId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [value]);

  const filtered = useMemo(() => {
    if (!query.trim() || query === value) return clients;
    return smartFilter(clients, query, (c) => [c.CODIGO, c.NOMBRE]);
  }, [clients, query, value]);

  const handleSelect = (display: string) => {
    onChange(display);
    setQuery(display);
    setOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setQuery('');
    setOpen(true);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
          {label}
        </label>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-secondary)]" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (!e.target.value) onChange('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setQuery(value);
            } else if (e.key === 'Enter' && open && filtered.length > 0) {
              e.preventDefault();
              handleSelect(filtered[0].DISPLAY);
            }
          }}
          placeholder={placeholder}
          className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] pl-9 pr-9 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]/70"
        />
        {(query || value) && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Limpiar cliente"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] py-1 shadow-lg"
        >
          {filtered.length === 0 ? (
            <li className="px-3.5 py-2.5 text-xs text-[var(--ink-secondary)]">
              Sin coincidencias para "{query}"
            </li>
          ) : (
            filtered.slice(0, 40).map((c) => {
              const selected = c.DISPLAY === value;
              return (
                <li key={c.CODIGO} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(c.DISPLAY)}
                    className={`w-full text-left px-3.5 py-2.5 text-sm flex items-baseline gap-2 hover:bg-[var(--surface-subtle)] ${
                      selected ? 'bg-[var(--brand-soft)] font-semibold text-[var(--brand)]' : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular shrink-0">
                      {c.CODIGO}
                    </span>
                    <span className="truncate">{c.NOMBRE}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
