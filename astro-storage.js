/* Astro Sketchbook storage helper (shared by all pages).
   - Progress (XP, ticks) is tiny: it stays in localStorage.
   - Drawings are big: they live in IndexedDB, which has far more room.
   - Drawings saved the old way are moved over automatically. */
(function(){
  const OLD_KEY = 'astro_sketchbook_gallery';
  const DB_NAME = 'astro_sketchbook', STORE = 'drawings';
  const pending = {};
  let dbPromise = null;

  function openDB(){
    if(!dbPromise){
      dbPromise = new Promise((resolve, reject)=>{
        const timer = setTimeout(()=>reject(new Error('IndexedDB timeout')), 4000);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = ()=> req.result.createObjectStore(STORE, {keyPath:'conceptId'});
        req.onsuccess = ()=>{ clearTimeout(timer); resolve(req.result); };
        req.onerror = ()=>{ clearTimeout(timer); reject(req.error); };
      });
      dbPromise.catch(()=>{ dbPromise = null; });
    }
    return dbPromise;
  }
  /* run one job; resolves only when the change is really written */
  async function run(mode, job){
    const db = await openDB();
    return new Promise((resolve, reject)=>{
      const tx = db.transaction(STORE, mode);
      const req = job(tx.objectStore(STORE));
      tx.oncomplete = ()=> resolve(req && req.result);
      tx.onerror = tx.onabort = ()=> reject(tx.error);
    });
  }

  function readOld(){
    try { return JSON.parse(localStorage.getItem(OLD_KEY) || '[]'); } catch(e){ return []; }
  }
  function newest(a, b){
    const map = new Map();
    a.concat(b).forEach(g=>{
      const had = map.get(g.conceptId);
      if(!had || g.timestamp > had.timestamp) map.set(g.conceptId, g);
    });
    return [...map.values()];
  }

  async function migrate(){
    const old = readOld();
    if(!old.length) return;
    const have = await run('readonly', s=>s.getAll());
    const moving = newest(have, old);
    await run('readwrite', s=>{ moving.forEach(g=>s.put(g)); });
    localStorage.removeItem(OLD_KEY);   /* only after the copy is safe */
  }

  function warn(){
    if(document.getElementById('storageWarn') || !document.body) return;
    const box = document.createElement('div');
    box.id = 'storageWarn';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:999;background:#FF8B5E;color:#0B1026;border-radius:14px;padding:14px;font-weight:700;text-align:center;';
    box.textContent = '🎒 Storage is full! Your stars are not saving. Please show a grown-up. 🙋';
    box.onclick = ()=> box.remove();
    document.body.appendChild(box);
  }
  function flush(){
    Object.keys(pending).forEach(key=>{
      try { localStorage.setItem(key, pending[key]); delete pending[key]; }
      catch(e){ warn(); }
    });
  }

  const ready = migrate().catch(e=>console.error('Drawing move failed', e)).then(flush);

  /* if there is no IndexedDB, keep a small JPEG copy the old way */
  function shrink(dataURL){
    return new Promise(resolve=>{
      const img = new Image();
      img.onload = ()=>{
        const c = document.createElement('canvas');
        c.width = 360; c.height = Math.round(360 * img.height / img.width);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = ()=> resolve(dataURL);
      img.src = dataURL;
    });
  }

  window.AstroStore = {
    ready,
    getJSON(key, fallback){
      try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch(e){ return fallback; }
    },
    setJSON(key, value){
      const text = JSON.stringify(value);
      try { localStorage.setItem(key, text); delete pending[key]; return true; }
      catch(e){
        pending[key] = text;
        ready.then(flush);   /* moving drawings frees space, then try again */
        return false;
      }
    },
    async saveDrawing(entry){
      await ready;
      try { await run('readwrite', s=>s.put(entry)); return true; }
      catch(e){
        try {
          const small = Object.assign({}, entry, {dataURL: await shrink(entry.dataURL)});
          const list = readOld().filter(g=>g.conceptId !== entry.conceptId).concat(small);
          localStorage.setItem(OLD_KEY, JSON.stringify(list));
          return true;
        } catch(e2){ console.error('Gallery save failed', e2); return false; }
      }
    },
    async getDrawings(){
      await ready;
      let fromDB = [];
      try { fromDB = await run('readonly', s=>s.getAll()); } catch(e){ console.error(e); }
      return newest(fromDB, readOld());
    },
    async deleteDrawing(conceptId){
      await ready;
      try { await run('readwrite', s=>s.delete(conceptId)); } catch(e){ console.error(e); }
      const list = readOld();
      if(list.some(g=>g.conceptId === conceptId)){
        try { localStorage.setItem(OLD_KEY, JSON.stringify(list.filter(g=>g.conceptId !== conceptId))); } catch(e){}
      }
    }
  };

  /* ask the browser not to throw our data away */
  if(navigator.storage && navigator.storage.persist){ navigator.storage.persist().catch(()=>{}); }
})();
