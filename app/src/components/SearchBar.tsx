/**
 * 52 px search field; queries the on-device FTS index as the user types.
 * On phones, focusing it opens the full-screen search view (`searchOpen`): the same input stays
 * focused (so the keyboard stays up) and a back arrow replaces the magnifier.
 */
import { ArrowLeft, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clearAll, runSearch } from '../lib/actions';
import { goBack } from '../lib/backNav';
import { useApp } from '../store/appStore';

export function SearchBar({ fullScreenOnFocus = false }: { fullScreenOnFocus?: boolean }) {
  const { t } = useTranslation();
  const query = useApp((s) => s.query);
  const searchOpen = useApp((s) => s.searchOpen);
  const [text, setText] = useState(query);
  const input = useRef<HTMLInputElement>(null);

  // Keep the field in sync when the store changes (e.g. a result was chosen).
  useEffect(() => setText(query), [query]);

  useEffect(() => {
    if (text === query) return;
    const id = setTimeout(() => void runSearch(text), 120);
    return () => clearTimeout(id);
  }, [text, query]);

  const clear = () => {
    if (!searchOpen) return clearAll();
    // In the search view, X only clears the text and keeps typing.
    setText('');
    useApp.getState().set({ query: '', results: [], searchNote: null });
    input.current?.focus();
  };

  return (
    <div className="relative flex h-[52px] items-center rounded-[14px] border border-border bg-bg shadow-lg shadow-black/30">
      {searchOpen ? (
        <button type="button" onClick={() => goBack()} aria-label={t('nav.back')} data-testid="search-back"
          className="ml-1 grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-text">
          <ArrowLeft size={22} strokeWidth={2.2} />
        </button>
      ) : (
        <Search aria-hidden className="ml-4 shrink-0 text-text-muted" size={20} strokeWidth={2.2} />
      )}
      <input
        ref={input}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => fullScreenOnFocus && !searchOpen && useApp.getState().set({ searchOpen: true })}
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
        enterKeyHint="search"
        autoComplete="off"
        onKeyDown={(e) => e.key === 'Enter' && input.current?.blur()} // "Search" key: hide keyboard, show list
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] text-text placeholder:text-text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button type="button" onClick={clear} aria-label={t('search.clear')} className="mr-1 grid h-11 w-11 place-items-center rounded-[10px] text-text-muted">
          <X size={20} strokeWidth={2.2} />
        </button>
      )}
    </div>
  );
}
