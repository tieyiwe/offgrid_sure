/** 52 px search field; queries the on-device FTS index as the user types. */
import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clearAll, runSearch } from '../lib/actions';
import { useApp } from '../store/appStore';

export function SearchBar() {
  const { t } = useTranslation();
  const query = useApp((s) => s.query);
  const [text, setText] = useState(query);

  // Keep the field in sync when the store changes (e.g. a result was chosen).
  useEffect(() => setText(query), [query]);

  useEffect(() => {
    if (text === query) return;
    const id = setTimeout(() => void runSearch(text), 120);
    return () => clearTimeout(id);
  }, [text, query]);

  return (
    <div className="relative flex h-[52px] items-center rounded-[14px] border border-border bg-bg shadow-lg shadow-black/30">
      <Search aria-hidden className="ml-4 shrink-0 text-text-muted" size={20} strokeWidth={2.2} />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
        enterKeyHint="search"
        autoComplete="off"
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] text-text placeholder:text-text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button type="button" onClick={clearAll} aria-label={t('search.clear')} className="mr-1 grid h-11 w-11 place-items-center rounded-[10px] text-text-muted">
          <X size={20} strokeWidth={2.2} />
        </button>
      )}
    </div>
  );
}
