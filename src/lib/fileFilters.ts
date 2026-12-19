export interface FileFilterState {
  sortBy: 'date' | 'size' | 'name';
  sortDir: 'asc' | 'desc';
  size: 'all' | 'small' | 'medium' | 'large' | 'xlarge';
  date: 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
  from: string; to: string;
  type: 'all' | 'images' | 'videos' | 'documents' | 'audio' | 'other';
  driveId: string;
}
export const defaultFilters: FileFilterState = { sortBy:'date', sortDir:'desc', size:'all', date:'all', from:'', to:'', type:'all', driveId:'' };
const MB = 1024*1024;
function typeOf(m=''){ if(m.includes('image'))return 'images'; if(m.includes('video'))return 'videos'; if(m.includes('audio'))return 'audio'; if(/pdf|document|text|sheet|presentation/.test(m))return 'documents'; return 'other'; }
export function applyFileFilters<T extends {name:string;mimeType:string;size?:string|number;modifiedTime?:string;driveId?:string}>(files:T[], f:FileFilterState):T[]{
  const now=Date.now(); const day=864e5;
  const out=files.filter(x=>{
    const size=Number(x.size||0);
    if(f.size==='small'&&size>=1*MB)return false;
    if(f.size==='medium'&&(size<1*MB||size>=10*MB))return false;
    if(f.size==='large'&&(size<10*MB||size>=100*MB))return false;
    if(f.size==='xlarge'&&size<100*MB)return false;
    const t=new Date(x.modifiedTime||0).getTime();
    if(f.date==='today'&&now-t>day)return false;
    if(f.date==='week'&&now-t>7*day)return false;
    if(f.date==='month'&&now-t>30*day)return false;
    if(f.date==='year'&&now-t>365*day)return false;
    if(f.date==='custom'){ if(f.from&&t<new Date(f.from).getTime())return false; if(f.to&&t>new Date(f.to).getTime()+day)return false; }
    if(f.type!=='all'&&typeOf(x.mimeType)!==f.type)return false;
    if(f.driveId&&x.driveId!==f.driveId)return false;
    return true;
  });
  const dir=f.sortDir==='asc'?1:-1;
  return out.sort((a,b)=>dir*(f.sortBy==='name'?a.name.localeCompare(b.name):f.sortBy==='size'?Number(a.size||0)-Number(b.size||0):new Date(a.modifiedTime||0).getTime()-new Date(b.modifiedTime||0).getTime()));
}
export function activeFilterChips(f:FileFilterState):{key:string;label:string}[]{
  const c:{key:string;label:string}[]=[];
  if(f.sortBy!=='date'||f.sortDir!=='desc')c.push({key:'sort',label:`Sort: ${f.sortBy} ${f.sortDir==='asc'?'↑':'↓'}`});
  if(f.size!=='all')c.push({key:'size',label:{small:'< 1 MB',medium:'1–10 MB',large:'10–100 MB',xlarge:'100 MB+'}[f.size]});
  if(f.date!=='all')c.push({key:'date',label:f.date==='custom'?`${f.from||'…'} → ${f.to||'…'}`:{today:'Today',week:'Last 7 days',month:'Last 30 days',year:'Last year'}[f.date]});
  if(f.type!=='all')c.push({key:'type',label:f.type});
  if(f.driveId)c.push({key:'driveId',label:'One drive'});
  return c;
}
