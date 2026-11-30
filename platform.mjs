import {deskTrade,researchDeskJournal} from './platform-data.mjs';
import {niftyOnly} from './entry-policy.mjs';
import {paperSize} from './paper-sizing.mjs';
import {deskHtml,deskHtmlFor,deskCss,deskJs} from './platform-page.mjs';
import {approvedDesk,beginDesk,logoutDesk,privateJson,sameOrigin,deskSessionStatus} from './platform-auth.mjs';
import {deskSnapshot} from './platform-data.mjs';
import {chainCommand} from './router.mjs';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','permissions-policy':'camera=(), microphone=(), geolocation=()','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const snapshots=new WeakMap(),charts=new WeakMap();
const executionScript=`
(()=>{
 const labels={REAL_READY:'REAL NRML · waiting for setup',REAL_POSITION:'REAL NRML · position open',REAL_ORDER_PENDING:'REAL · order unconfirmed',REAL_EXIT_PENDING:'REAL · exit pending',REAL_EXIT_UNCONFIRMED:'REAL · square-off unconfirmed',REAL_CONNECTION_PENDING:'REAL · connection unconfirmed',PAPER:'PAPER',PAPER_FALLBACK:'PAPER · fallback entry',PAPER_WAITING:'PAPER · waiting for valid setup'};
 const reasons={INSUFFICIENT_FUNDS:'funds insufficient',BROKER_ZERO_FILL:'zero broker fill',REAL_NOT_CONFIGURED:'real connection inactive',REAL_SCHEDULE:'paper schedule',REAL_SESSION_CLOSED:'real entry window closed'};
 const badge=document.getElementById('execution-mode');
 if(!badge)return;
 function renderPaperDecisions(data){
  const panel=document.getElementById('paper-decisions'),list=document.getElementById('paper-decision-list');
  if(!panel||!list||!data)return;
  const explain={PAPER_TARGET_UNDER_10_POINTS:'planned target was below +10 points',PAPER_TARGET_UNDER_15_POINTS:'planned target was below +15 points',FULL_POSITION_DEPTH_RECHECK_REJECTED:'insufficient quantity at the checked ask',PAPER_RECHECK_MOVE_TOO_LARGE:'premium moved outside the allowed entry range',PAPER_ENTRY_WINDOW_CLOSED:'outside the paper entry window',PAPER_RECHECK_QUOTE_UNAVAILABLE:'broker quote unavailable'};
  const reason=code=>explain[code]||String(code||'reason unavailable').toLowerCase().replaceAll('_',' ');
  const money=value=>Number.isFinite(value)?'₹'+value.toFixed(2):null;
  const recent=(Array.isArray(data.reviews)?data.reviews:[]).map(item=>{
   const result={PAPER_ENTRY:'Paper entry',REJECTED:'Rejected',NO_TRADE:'No trade'}[item.outcome]||'Review';
   const time=new Date(item.at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false});
   const prices=[['entry',item.entry],['proposed entry',item.proposal],['checked ask',item.ask],['checked bid',item.bid],['SL',item.stop],['planned target',item.target]]
    .filter(([,value])=>money(value)).map(([label,value])=>label+' '+money(value));
   const li=document.createElement('li');
   li.textContent=[time+' IST',result,item.symbol,reason(item.reason),item.checkStage==='AI_VALIDATION'?'AI quote':item.checkStage==='ENTRY_RECHECK'?(item.fresh===false?'entry recheck · fresh quote unavailable':'entry recheck'):null,...prices,item.objectivePoints?'+'+item.objectivePoints+'-point tier':null,item.delivery==='DELIVERY_UNCONFIRMED'?'Telegram delivery unconfirmed':null].filter(Boolean).join(' · ');
   return li;
  });
  document.getElementById('paper-decision-block').textContent=data.block?'Scanner · '+reason(data.block):recent.length?'':'Waiting for a paper decision.';
  list.replaceChildren(...recent);
  panel.hidden=false;
 }
 async function updateExecution(){
  if(document.hidden||document.getElementById('logout')?.hidden)return;
  try{
   const response=await fetch('/platform/execution',{cache:'no-store'});
   if(!response.ok)throw Error();
   const {mode,reason,lots,paperDecisions}=await response.json();
   badge.textContent=(labels[mode]||'Execution status unavailable')+(reasons[reason]?' · '+reasons[reason]:'')+(mode==='PAPER_FALLBACK'&&Number.isSafeInteger(lots)?' · '+lots+' lot'+(lots===1?'':'s'):'');
   renderPaperDecisions(paperDecisions);
  }catch{badge.textContent='Execution status unavailable';}
 }
 const logout=document.getElementById('logout');
 if(logout)new MutationObserver(updateExecution).observe(logout,{attributes:true,attributeFilter:['hidden']});
 document.getElementById('refresh')?.addEventListener('click',updateExecution);
 document.addEventListener('visibilitychange',updateExecution);
 setInterval(updateExecution,60000);
 updateExecution();
})();`;
async function snapshot(env,deps){const old=snapshots.get(env);if(old&&Date.now()-old.at<15000)return old.promise;const promise=deskSnapshot(env,deps);snapshots.set(env,{at:Date.now(),promise});try{return await promise}catch(e){snapshots.delete(env);throw e;}}
async function chart(env,deps,tradeId){
 let instrumentToken='Nifty 50',exchangeSegment='nse_cm',symbol='NIFTY 50',kind='INDEX';
 if(tradeId&&tradeId!=='index'){
  if(tradeId.length>240)throw Error('CHART_NOT_LISTED');
  const trade=(await snapshot(env,deps)).trades.find(t=>t.id===tradeId);
  if(!trade||trade.provider!=='KOTAK_NEO'||!/^\d{1,12}$/.test(trade.instrumentToken||''))throw Error('CHART_NOT_LISTED');
  instrumentToken=trade.instrumentToken;exchangeSegment=trade.exchange==='NFO'?'nse_fo':null;if(!exchangeSegment)throw Error('CHART_NOT_LISTED');symbol=trade.symbol;kind='OPTION';
 }
 const old=charts.get(env),key=exchangeSegment+'|'+instrumentToken+'|'+deps.date;
 if(old?.key===key&&Date.now()-old.at<60000)return old.promise;
 const promise=(async()=>{
  const fromDate=new Date(Date.now()-6*86400000+19800000).toISOString().slice(0,10);
  const data=await chainCommand(env,'neo-read',{operation:'candles',args:{exchangeSegment,instrumentToken,fromDate,toDate:deps.date,interval:'1min'}});
  if(data.provider!=='KOTAK_NEO'||!Array.isArray(data.candles))throw Error('CHART_DATA_UNAVAILABLE');
  const sessionHours={openMinute:555,closeMinute:930};
  const candles=data.candles.filter(c=>{const d=new Date(c.at),local=new Date(d.getTime()+19800000),minute=local.getUTCHours()*60+local.getUTCMinutes();return minute>=sessionHours.openMinute&&minute<sessionHours.closeMinute&&d.getTime()+60000<=Date.now();}).slice(-2500);
  return {provider:'KOTAK_NEO',kind,symbol,asOf:data.receivedAt,sessionHours,candles,sessionValidated:false,ordersEnabled:false};
 })();charts.set(env,{key,at:Date.now(),promise});try{return await promise}catch(e){charts.delete(env);throw e;}
}
export async function platformFetch(request,env,deps){
 const path=new URL(request.url).pathname;if(path!=='/platform'&&!path.startsWith('/platform/'))return null;
 try{
  if(request.method==='GET'&&(path==='/platform'||path==='/platform/')){
   const html=deskHtmlFor(env).replace('<span class="pill amber">PAPER ONLY</span>','<span id="execution-mode" class="pill amber" aria-live="polite">Execution status</span>').replace('PAPER ENVIRONMENT<p>No real-money orders.</p>','PAPER JOURNAL<p>Simulated positions and results.</p>').replace('<section id="analysis-panel"', '<section id="paper-decisions" class="panel" hidden><h2>Paper entry and rejection reasons</h2><p id="paper-decision-block" class="small muted"></p><ul id="paper-decision-list"></ul></section><section id="analysis-panel"');
   return new Response(html,{headers:{...headers,'content-type':'text/html; charset=utf-8'}});
  }
  if(request.method==='GET'&&path==='/platform/style.css')return new Response(deskCss,{headers:{...headers,'content-type':'text/css; charset=utf-8'}});
  if(request.method==='GET'&&path==='/platform/app.js')return new Response(deskJs+'\n'+executionScript,{headers:{...headers,'content-type':'text/javascript; charset=utf-8'}});
  if(path==='/platform/auth'&&request.method==='POST')return await beginDesk(request,env);
  if(path==='/platform/logout'&&request.method==='POST')return await logoutDesk(request,env);
  if(path==='/platform/session'&&request.method==='GET')return deskSessionStatus(request,env);
  if(!await approvedDesk(request,env))return privateJson({message:'Approve this browser through Janggo first.'},401);
  if(path==='/platform/execution'&&request.method==='GET')return privateJson(await chainCommand(env,'execution-status'));
  if(path==='/platform/journal'&&request.method==='GET'){const day=new URL(request.url).searchParams.get('day');if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return privateJson({message:'Choose a valid date.'},400);const [chain,research]=await Promise.all([chainCommand(env,'journal',{day}),researchDeskJournal(env,day)]);return privateJson({day,trades:[...(chain.trades||[]).map(t=>deskTrade(t.body,'chain',t.state,t)),...(research.trades||[]).map(t=>deskTrade(t,'research',t.status))],retention:'Stored records have no automatic expiry; storage is finite.'});}
  if(path==='/platform/audit'&&request.method==='GET'){const p=new URL(request.url).searchParams;return privateJson(await chainCommand(env,'audit-events',{day:p.get('day'),tradeId:p.get('tradeId'),before:p.get('before'),limit:50}));}
  if(path==='/platform/data'&&request.method==='GET')return privateJson(await snapshot(env,deps));
  if(path==='/platform/chart'&&request.method==='GET')return privateJson(await chart(env,deps,new URL(request.url).searchParams.get('trade')));
  if(path==='/platform/settings'&&request.method==='POST'){
   if(!sameOrigin(request))return privateJson({message:'Use settings from your own desk page.'},403);
   const raw=await request.text();if(raw.length>256)return privateJson({message:'Invalid size setting.'},400);let d;try{d=JSON.parse(raw);paperSize(1,d.lots)}catch{return privateJson({message:'Choose a whole number from 1 to 10 lots.'},400);}
   if(!['chain','research'].includes(d.project))return privateJson({message:'Choose one of your two desks.'},400);
   if(d.project==='chain')await chainCommand(env,'paper-settings',{lots:d.lots});else await env.STATE.put('platform:paper-lots',JSON.stringify(d.lots));
   snapshots.delete(env);return privateJson({project:d.project,lots:d.lots,newEntriesOnly:true,ordersEnabled:false});
  }
  if(path==='/platform/control'&&request.method==='POST'){
   if(!sameOrigin(request))return privateJson({message:'Open controls from your own desk page.'},403);
   if(Number(request.headers.get('content-length'))>256)return privateJson({message:'Invalid control request.'},400);
   const input=await request.text();if(input.length>256)return privateJson({message:'Invalid control request.'},400);
   let d;try{d=JSON.parse(input)}catch{return privateJson({message:'Invalid control request.'},400);}
   if(!['chain','research'].includes(d.project)||!['pause','resume'].includes(d.action))return privateJson({message:'Only paper entry pause/resume is supported.'},400);
   if(d.project==='chain')await chainCommand(env,d.action);
   else await env.STATE.put('platform:research-paused',JSON.stringify(d.action==='pause'));
   snapshots.delete(env);return privateJson({project:d.project,paused:d.action==='pause',existingPositionsRemainMonitored:true,ordersEnabled:false});
  }
  return privateJson({message:'Page not found.'},404);
 }catch(error){
  console.warn('platform-request-unavailable:'+(/^DESK_[A-Z_]+$/.test(error?.message||'')?error.message:'DATA_UNAVAILABLE'));
  return privateJson({code:/^DESK_[A-Z_]+$/.test(error?.message||'')?error.message:'DESK_DATA_UNAVAILABLE',message:path==='/platform/chart'?'Broker candles are unavailable for this chart. No sample data was substituted.':'The desk could not complete this request. Please retry.'},503);
 }
}
