// Nuvem do Assisti!: login com Google e lista salva no Firebase.
// Só liga quando o config.js tem o FIREBASE_CONFIG preenchido.
const cfg = window.FIREBASE_CONFIG;
const inClaude = typeof window.claude?.use === 'function';

if (!window.AssistiCloud && !inClaude && cfg && cfg.apiKey && cfg.projectId){
  const V = '12.18.0', B = `https://www.gstatic.com/firebasejs/${V}/`;
  try{
    const [fa, fauth, fs] = await Promise.all([import(B + 'firebase-app.js'), import(B + 'firebase-auth.js'), import(B + 'firebase-firestore.js')]);
    const app = fa.initializeApp(cfg);
    const auth = fauth.getAuth(app);
    let db;
    try{ db = fs.initializeFirestore(app, {localCache:fs.persistentLocalCache({tabManager:fs.persistentMultipleTabManager()})}); }
    catch(e){ db = fs.getFirestore(app); }
    fauth.getRedirectResult(auth).catch(() => {});
    const toUser = u => u ? {uid:u.uid, name:u.displayName || 'Você', photo:u.photoURL || ''} : null;
    const api = {
      user:null,
      async signIn(){
        const p = new fauth.GoogleAuthProvider();
        p.setCustomParameters({prompt:'select_account'});
        try{ await fauth.signInWithPopup(auth, p); }
        catch(e){
          if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) await fauth.signInWithRedirect(auth, p);
          else throw e;
        }
      },
      signOut:() => fauth.signOut(auth),
      onUser(cb){ return fauth.onAuthStateChanged(auth, u => { api.user = toUser(u); cb(api.user); }); },
      watchItems(uid, cb, err){
        return fs.onSnapshot(fs.collection(db, 'users', uid, 'items'), {includeMetadataChanges:true},
          s => cb(s.docs.map(d => ({...d.data(), id:d.id})), s.metadata.fromCache), err);
      },
      setItem:(uid, it) => fs.setDoc(fs.doc(db, 'users', uid, 'items', it.id), it),
      deleteItem:(uid, id) => fs.deleteDoc(fs.doc(db, 'users', uid, 'items', id)),
      async getProfile(uid){ const s = await fs.getDoc(fs.doc(db, 'users', uid)); return s.exists() ? s.data() : null; },
      setProfile:(uid, data) => fs.setDoc(fs.doc(db, 'users', uid), data, {merge:true}),
      async readPublic(uid){
        const p = await fs.getDoc(fs.doc(db, 'users', uid));
        if (!p.exists()) return null;
        const its = await fs.getDocs(fs.collection(db, 'users', uid, 'items'));
        return {profile:p.data(), items:its.docs.map(d => ({...d.data(), id:d.id}))};
      }
    };
    window.AssistiCloud = api;
  }catch(e){ console.warn('Assisti!: nuvem indisponível agora', e); }
}
window.__cloudChecked = true;
window.dispatchEvent(new Event('cloud:ready'));
