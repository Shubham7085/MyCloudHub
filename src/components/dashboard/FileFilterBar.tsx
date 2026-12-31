import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { FileFilterState, defaultFilters, activeFilterChips } from '../../lib/fileFilters';

const chip=(active:boolean)=>`tap44 px-3.5 h-10 rounded-full text-xs font-bold transition-all active:scale-95 ${active?'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-indigo-500/30':'glass text-muted-foreground'}`;
export function FileFilterBar({value,onChange,drives=[]}:{value:FileFilterState;onChange:(f:FileFilterState)=>void;drives?:{id:string;name?:string;email?:string}[]}){
  const [open,setOpen]=useState(false); const chips=activeFilterChips(value);
  const set=(p:Partial<FileFilterState>)=>onChange({...value,...p});
  const clearChip=(k:string)=>{ if(k==='sort')set({sortBy:'date',sortDir:'desc'}); else if(k==='size')set({size:'all'}); else if(k==='date')set({date:'all',from:'',to:''}); else if(k==='type')set({type:'all'}); else if(k==='driveId')set({driveId:''}); };
  const Row=({label,children}:any)=>(<div><p className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground mb-2">{label}</p><div className="flex flex-wrap gap-2">{children}</div></div>);
  return(<div className="space-y-2">
    <div className="flex items-center gap-2 flex-wrap">
      <button onClick={()=>setOpen(true)} className="tap44 px-3.5 h-10 rounded-full text-xs font-bold glass flex items-center gap-1.5 active:scale-95"><SlidersHorizontal className="w-3.5 h-3.5"/> Filter & Sort{chips.length?` (${chips.length})`:''}</button>
      {chips.map(c=>(<button key={c.key} onClick={()=>clearChip(c.key)} className="tap44 px-3 h-9 rounded-full text-xs font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center gap-1 capitalize">{c.label}<X className="w-3 h-3"/></button>))}
      {chips.length>0&&<button onClick={()=>onChange(defaultFilters)} className="tap44 px-2 py-2 text-xs font-bold text-destructive">Clear all</button>}
    </div>
    {open&&(<div data-mi-sheet className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={()=>setOpen(false)}/>
      <div className="relative w-full sm:max-w-lg max-h-[86vh] overflow-y-auto glass-strong rounded-t-[1.75rem] sm:rounded-[1.75rem] p-5 space-y-5 pb-8">
        <div className="flex items-center justify-between"><h3 className="font-extrabold text-lg">Filter & Sort</h3><button aria-label="Close filters" onClick={()=>setOpen(false)} className="tap44 w-10 h-10 rounded-full glass flex items-center justify-center"><X className="w-4 h-4"/></button></div>
        <Row label="Sort by">{(['date','size','name'] as const).map(k=>(<button key={k} className={chip(value.sortBy===k)} onClick={()=>set({sortBy:k})}>{k==='date'?'Date':k==='size'?'Size':'Name'}</button>))}
          <button className={chip(value.sortDir==='asc')} onClick={()=>set({sortDir:'asc'})}>Small to Large ↑</button>
          <button className={chip(value.sortDir==='desc')} onClick={()=>set({sortDir:'desc'})}>Large to Small ↓</button></Row>
        <Row label="Size">{([['all','All'],['small','< 1 MB'],['medium','1–10 MB'],['large','10–100 MB'],['xlarge','100 MB+']] as const).map(([k,l])=>(<button key={k} className={chip(value.size===k)} onClick={()=>set({size:k})}>{l}</button>))}</Row>
        <Row label="Date">{([['all','All'],['today','Today'],['week','7 days'],['month','30 days'],['year','1 year'],['custom','Custom']] as const).map(([k,l])=>(<button key={k} className={chip(value.date===k)} onClick={()=>set({date:k})}>{l}</button>))}
          {value.date==='custom'&&(<div className="flex gap-2 w-full"><input type="date" aria-label="From date" value={value.from} onChange={e=>set({from:e.target.value})} className="flex-1 h-10 rounded-xl bg-background/60 border border-border/60 px-2 text-sm"/><input type="date" aria-label="To date" value={value.to} onChange={e=>set({to:e.target.value})} className="flex-1 h-10 rounded-xl bg-background/60 border border-border/60 px-2 text-sm"/></div>)}</Row>
        <Row label="Type">{([['all','All'],['images','Photos'],['videos','Videos'],['documents','Documents'],['audio','Audio'],['other','Other']] as const).map(([k,l])=>(<button key={k} className={chip(value.type===k)} onClick={()=>set({type:k})}>{l}</button>))}</Row>
        {drives.length>1&&(<Row label="Drive"><button className={chip(!value.driveId)} onClick={()=>set({driveId:''})}>All drives</button>{drives.map(d=>(<button key={d.id} className={chip(value.driveId===d.id)} onClick={()=>set({driveId:d.id})}>{d.email||d.name||'Drive'}</button>))}</Row>)}
        <div className="flex gap-2 pt-1"><button onClick={()=>onChange(defaultFilters)} className="flex-1 h-11 rounded-full glass font-bold text-sm">Clear all</button><button onClick={()=>setOpen(false)} className="flex-1 h-11 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white font-bold text-sm shadow-lg shadow-indigo-500/30">Show results</button></div>
      </div></div>)}
  </div>);
}
