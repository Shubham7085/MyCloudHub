import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, File, Folder, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { FilePreviewModal, PreviewableFile } from './FilePreviewModal';
import { directThumbUrl, isFolder } from '../../lib/fileUtils';
import { Button } from '../ui/Button';

interface GlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GlobalSearch({ isOpen, onClose }: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [limit, setLimit] = useState(25);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const seqRef = useRef(0);
  const [recent, setRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('mch-recent-searches') || '[]'); } catch { return []; } });

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
      seqRef.current++;
      setQuery('');
      setResults([]); setTotal(0); setHasMore(false);
      setSearchError(''); setSearchedQuery(''); setLimit(25); setLoading(false);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!isOpen) {
          // Note: Needs a global event listener to open it, which we'll add in Topbar
        }
      }
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const seq = ++seqRef.current;
    if (!query.trim()) {
      setResults([]); setSearchedQuery(''); setLoading(false); setSearchError(''); setHasMore(false); setTotal(0);
      return;
    }
    setLoading(true); // immediately, so debounce gap never shows "No results"
    setSearchError('');

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/drives/search/all?q=${encodeURIComponent(query)}&limit=${limit}`, { credentials: 'include' });
        if (seqRef.current !== seq) return; // a newer search superseded this one
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || `Search failed (${res.status})`);
        }
        const data = await res.json();
        if (seqRef.current !== seq) return;
        setResults(data.results || []); setTotal(data.total ?? (data.results || []).length);
        setHasMore(!!data.hasMore); setSearchedQuery(query); setSearchError('');
      } catch (err: any) {
        if (seqRef.current !== seq) return;
        // A failed search is an error, not "no results". Keep any
        // previous results on screen rather than blanking the list.
        setSearchError(err?.message || 'Search failed. Please try again.');
        setSearchedQuery(query);
      } finally {
        if (seqRef.current === seq) setLoading(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [query, limit, retryNonce]);

  return (<>
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center pt-20 px-4 bg-background/80 backdrop-blur-sm">
          <div className="absolute inset-0" onClick={onClose} />
          
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            className="w-full max-w-2xl bg-card rounded-2xl shadow-2xl border border-border overflow-hidden relative flex flex-col max-h-[70vh]"
          >
            <div className="flex items-center p-4 border-b border-border">
              <Search className="w-5 h-5 text-muted-foreground mr-3 shrink-0" />
              <input
                ref={inputRef}
                className="flex-1 bg-transparent border-none outline-none text-lg text-foreground placeholder:text-muted-foreground"
                placeholder="Search by name, or AI: beach photo, wedding, bill..."
                value={query}
                onChange={e => { setQuery(e.target.value); setLimit(25); }} onKeyDown={e => { if (e.key === 'Enter' && query.trim()) { const r = [query.trim(), ...recent.filter(x => x !== query.trim())].slice(0, 8); setRecent(r); localStorage.setItem('mch-recent-searches', JSON.stringify(r)); } }}
              />
              <Button variant="ghost" size="icon" onClick={onClose} className="tap44 shrink-0 h-9 w-9 ml-2">
                <X className="w-4 h-4" />
              </Button>
            </div>
            
            <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
              {loading && results.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground flex items-center justify-center gap-2">
                  <div className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                  Searching...
                </div>
              ) : results.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <p className="px-3 pt-2 pb-1 text-xs font-bold text-muted-foreground flex items-center gap-2">{total}{hasMore ? '+' : ''} file{total === 1 && !hasMore ? '' : 's'} found{hasMore ? ` · showing first ${results.length}` : ''}{loading && <span className="inline-flex items-center gap-1.5 font-semibold"><span className="w-3 h-3 rounded-full border-2 border-primary border-t-transparent animate-spin" />Updating…</span>}</p>
                  {results.map((result, i) => (
                    <div 
                      key={i}
                      className="flex items-center gap-3 p-3 hover:bg-muted/50 rounded-lg cursor-pointer transition-colors"
                      onClick={() => {
                        onClose();
                        if (isFolder(result.mimeType)) navigate(`/drives/${result.driveId}`, { state: { initialFolder: { id: result.id, name: result.name } } });
                        else setPreviewFile(result);
                      }}
                    >
                      {(result.mimeType?.includes('image') || result.mimeType?.includes('video')) && directThumbUrl(result, 200) ? (
                        <img src={directThumbUrl(result, 200)} alt="" loading="lazy" referrerPolicy="no-referrer"
                          onError={(e:any)=>{e.currentTarget.style.display='none';}}
                          className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center shrink-0">
                          {isFolder(result.mimeType) ? <Folder className="w-5 h-5 text-blue-500" /> : <File className="w-5 h-5 text-slate-500" />}
                        </div>
                      )}
                      <div className="flex-1 overflow-hidden">
                        <h4 className="font-medium text-sm truncate text-foreground">{result.name}</h4>
                        <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
                          Drive: {result.driveName}
                        </p>
                        {result.aiCaption && <p className="text-xs text-violet-600 dark:text-violet-300 truncate">✨ {result.aiCaption}</p>}
                        {result.aiTags?.length > 0 && <p className="flex flex-wrap gap-1 mt-1">{result.aiTags.slice(0,5).map((t:string)=>(<span key={t} className="text-xs font-bold px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300">{t}</span>))}</p>}
                      </div>
                    </div>
                  ))}
                  {hasMore && limit < 50 && <button className="w-full py-3 text-sm font-semibold text-primary" onClick={() => setLimit(l => Math.min(50, l + 25))}>Show more results</button>}
                  {hasMore && limit >= 50 && <p className="w-full py-3 text-center text-xs text-muted-foreground">Showing the first {results.length} matches — refine your search to see more.</p>}
                </div>
              ) : searchError && searchedQuery === query ? (
                <div className="p-8 text-center">
                  <p className="text-red-500 font-semibold">{searchError}</p>
                  <button className="mt-3 px-4 py-2 rounded-full glass text-sm font-bold text-foreground" onClick={() => setRetryNonce(n => n + 1)}>Try again</button>
                </div>
              ) : query.trim() && searchedQuery === query ? (
                <div className="p-8 text-center text-muted-foreground">
                  No results found for "{query}"
                </div>
              ) : query.trim() ? (
                <div className="p-8 text-center text-muted-foreground flex items-center justify-center gap-2"><div className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />Searching…</div>
              ) : (
                <div className="p-8 text-center text-muted-foreground">
                  <p>Search by name or AI tags — for example beach, wedding, bill (AI must be on and the photo analysed)</p>
                  {recent.length > 0 && <div className="flex flex-wrap gap-2 justify-center mt-4">{recent.map(r => <button key={r} onClick={() => setQuery(r)} className="tap44 px-3 py-2 rounded-full bg-muted text-xs font-semibold">{r}</button>)}</div>}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    <FilePreviewModal file={previewFile} files={results.filter((r:any)=>!isFolder(r.mimeType))} onClose={() => setPreviewFile(null)} />
  </>);
}
