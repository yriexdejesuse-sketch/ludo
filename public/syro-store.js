/* SYRO GAMES — Apparences v2026-11-30
   Un seul thème : FOOT (stade, ballon, cartons, clameur).
   Les autres packs (classique, musique, afro, gaming, animé) ont été retirés. */
'use strict';
window.SyroAuth = (function(){
  const SHOP_CATALOG = [
    {id:'pawn_foot',  cat:'pion',    name:'Ballon Foot', price:0, preview:'⚽', desc:'Ballon aux couleurs de ton équipe'},
    {id:'board_foot', cat:'plateau', name:'Stade',       price:0, preview:'🏟️', desc:'Pelouse + tribunes + stars'},
    {id:'dice_foot',  cat:'de',      name:'Carton Foot', price:0, preview:'🟨', desc:'Dés style carton jaune/rouge'},
    {id:'sound_foot', cat:'son',     name:'Stade',       price:0, preview:'📣', desc:'Clameur du public'}
  ];
  const DEFAULT_EQ = { pawn:'pawn_foot', board:'board_foot', dice:'dice_foot', sound:'sound_foot' };

  function getInv(){ try{ return JSON.parse(localStorage.getItem('syro_inv')||'[]'); }catch(e){ return []; } }
  function getEq(){ try{ return JSON.parse(localStorage.getItem('syro_eq')||'{}'); }catch(e){ return {}; } }
  function renderHeader(){}
  function renderDashboard(){
    const dn=document.getElementById('dashName'); const ds=document.getElementById('dashSub');
    if(!dn) return; dn.textContent='Bienvenue 👋'; if(ds) ds.textContent='Choisis ton mode et joue direct !';
  }
  function applyEquipped(){
    const eq=getEq();
    document.documentElement.dataset.pawnSkin = eq.pawn || DEFAULT_EQ.pawn;
    document.documentElement.dataset.boardSkin = eq.board || DEFAULT_EQ.board;
    document.documentElement.dataset.diceSkin = eq.dice || DEFAULT_EQ.dice;
    document.documentElement.dataset.soundPack = eq.sound || DEFAULT_EQ.sound;
  }
  function init(){
    try{
      /* un seul thème : on force le pack Foot (les anciennes sauvegardes
         pointant vers un thème supprimé sont écrasées). */
      localStorage.setItem('syro_eq', JSON.stringify(DEFAULT_EQ));
      localStorage.setItem('syro_inv', JSON.stringify(SHOP_CATALOG.map(x => x.id)));
      localStorage.removeItem('syro_pseudo');
      localStorage.removeItem('syro_xp');
    }catch(e){}
    renderDashboard(); applyEquipped();
  }
  function equipItem(id){
    const item=SHOP_CATALOG.find(x=>x.id===id); if(!item) throw new Error('Item inconnu');
    const catKey=item.cat==='pion'?'pawn': item.cat==='plateau'?'board': item.cat==='de'?'dice':'sound';
    const eq=getEq(); eq[catKey]=id;
    localStorage.setItem('syro_eq', JSON.stringify(eq));
    applyEquipped();
    return eq;
  }
  function addXp(){} function addWin(){} function getCoins(){ return 0; }
  function getLeaderboard(){ return Promise.resolve([]); }
  function buyItem(id){ return Promise.resolve(equipItem(id)); }
  return { init, renderHeader, renderDashboard, equipItem, SHOP_CATALOG, getEq, getInv, getCoins, addXp, addWin, getLeaderboard, buyItem, getUser:()=>null, getProfile:()=>null, getPseudo:()=>'', setPseudo:()=>{}, friendlyError:(e)=>e.message||'Erreur' };
})();
