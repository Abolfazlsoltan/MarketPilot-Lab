"use strict";
document.body.dataset.marketpilotAppBooted="1";
const $=id=>document.getElementById(id);
const ACTIVE_ACCOUNT_KEY=(()=>{try{return localStorage.getItem("marketpilot.activeUser.v1")||"guest";}catch(_){return"guest";}})();
const KEY="marketpilot.local.v2."+ACTIVE_ACCOUNT_KEY.replace(/[^a-zA-Z0-9._-]/g,"_"), INITIAL=10000, PAPER_FEE_RATE=0.001, PAPER_SLIPPAGE_RATE=0.0005, BACKUP_STAMP_KEY="marketpilot.backup.last-export-request.v1";
const MODE_KEY="marketpilot.mode.v1";
function getModeStorage(){try{return window.localStorage;}catch(_){return null;}}
let appMode=window.MarketMode?window.MarketMode.load(getModeStorage(),MODE_KEY):"live";
const isPaperMode=()=>Boolean(window.MarketMode&&window.MarketMode.canSimulate(appMode));
const state={rows:[],trade:null,cashAction:null,chart:null,chartObserver:null,scanning:false,scanAgain:false,timer:null,refreshTimer:null,lastScanAt:0,dataTimeframe:null,paperPilotRunning:false,pilotCycleBusy:false,pilotRunOncePending:false,marketSocket:null,marketSocketRetryTimer:null,marketSocketRetryDelay:1000,marketSocketSymbolsKey:"",marketStreamRenderTimer:null,marketStreamStatus:"stopped",marketStreamLastUpdateAt:0};
const money=n=>Number(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fa=n=>Number(n||0).toLocaleString("fa-IR",{maximumFractionDigits:2});
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const DEFAULT_PILOT_SETTINGS=Object.freeze({maxPositionPct:0.20,reservePct:0.15,stopLossPct:0.03,takeProfitPct:0.06});
function normalizePilotSettings(value){
 const v=value&&typeof value==="object"?value:{};
 const allowed={maxPositionPct:[0.10,0.15,0.20],reservePct:[0.10,0.15,0.20],stopLossPct:[0,0.02,0.03,0.05,0.08],takeProfitPct:[0,0.04,0.06,0.08,0.12]};
 const result={};
 for(const [key,choices] of Object.entries(allowed)){const n=Number(v[key]);result[key]=choices.includes(n)?n:DEFAULT_PILOT_SETTINGS[key];}
 return result;
}
function fresh(){return {version:2,profile:{name:"معامله‌گر",email:""},cash:INITIAL,startingCash:INITIAL,externalFlows:0,positions:{},history:[],closedTrades:[],pilotSettings:{...DEFAULT_PILOT_SETTINGS},pilotLog:[],pilotPeakEquity:INITIAL,fxRateToman:0};}
function load(){try{const v=JSON.parse(localStorage.getItem(KEY));if(v?.version===2&&Number.isFinite(v.cash)&&v.cash>=0&&v.positions&&typeof v.positions==="object"&&Array.isArray(v.history)){if(!Number.isFinite(v.externalFlows))v.externalFlows=0;if(!Number.isFinite(v.startingCash)||v.startingCash<=0)v.startingCash=INITIAL;if(!v.profile||typeof v.profile.name!=="string")v.profile={name:"معامله‌گر",email:""};if(!Array.isArray(v.closedTrades))v.closedTrades=[];v.pilotSettings=normalizePilotSettings(v.pilotSettings);if(!Array.isArray(v.pilotLog))v.pilotLog=[];if(!Number.isFinite(Number(v.fxRateToman))||Number(v.fxRateToman)<0)v.fxRateToman=0;if(!Number.isFinite(v.pilotPeakEquity)||v.pilotPeakEquity<=0)v.pilotPeakEquity=v.startingCash;for(const s of Object.keys(v.positions)){const p=v.positions[s];if(!p||!Number.isFinite(p.amount)||p.amount<=0||!Number.isFinite(p.avgPrice)||p.avgPrice<=0)delete v.positions[s];}return v;}}catch(e){console.warn("Local profile read failed",e);}return fresh();}
let book=load();
function save(){try{localStorage.setItem(KEY,JSON.stringify(book));}catch(e){notify("فضای ذخیره‌سازی مرورگر کافی نیست.");}}
function notify(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(state.timer);state.timer=setTimeout(()=>$("toast").classList.remove("show"),2600);}
const NATIVE_DEFAULT_SYMBOLS=["BTC/USDT","ETH/USDT","BNB/USDT","SOL/USDT","XRP/USDT","ADA/USDT","DOGE/USDT","AVAX/USDT","LINK/USDT","DOT/USDT"];
const IS_NATIVE_APP=Boolean(window.Capacitor?.isNativePlatform?.())||(location.protocol==="https:"&&location.hostname==="localhost");
const IS_ANDROID_NATIVE_APP=Boolean(window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.getPlatform?.()==="android");
document.querySelectorAll("[data-android-only]").forEach(element=>{element.hidden=!IS_ANDROID_NATIVE_APP;});

async function publicMarketRequest(path,params){const query=new URLSearchParams(params);for(const base of ["https://data-api.binance.vision/api/v3/","https://api.binance.com/api/v3/"]){for(let attempt=0;attempt<2;attempt++){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);try{const response=await fetch(base+path+"?"+query.toString(),{signal:controller.signal});let body=null;try{body=await response.json();}catch{body=null;}if(response.status===400)throw Object.assign(new Error("این نماد در بازار پیدا نشد"),{permanent:true});if(response.status===429||response.status>=500)throw new Error("محدودیت یا اختلال موقت بازار");if(!response.ok||body==null)throw new Error("داده عمومی بازار در دسترس نیست.");return body;}catch(error){if(error&&error.permanent)throw error;}finally{clearTimeout(timer);}if(attempt===0)await new Promise(resolve=>setTimeout(resolve,450));}}throw new Error("اتصال به سرویس عمومی بازار برقرار نشد.");}
async function fetchNativeCandles(symbol,timeframe,limit){if(!window.MarketMath)throw new Error("موتور تحلیل بارگذاری نشد.");const pair=symbol.replace("/","").toUpperCase();const rows=await publicMarketRequest("klines",{symbol:pair,interval:timeframe,limit:String(limit)});if(!Array.isArray(rows))throw new Error("داده کندل نامعتبر است.");const candles=MarketMath.cleanCandles(rows.map(c=>[Number(c[0]),Number(c[1]),Number(c[2]),Number(c[3]),Number(c[4]),Number(c[5])]));if(candles.length<10)throw new Error("داده کندل نامعتبر است.");return candles;}
function friendlyError(error){const message=String(error&&error.message||"");return /[\u0600-\u06FF]/.test(message)&&message.length<180?message:"داده این نماد موقتاً دریافت نشد";}
async function mapWithLimit(items,limit,worker){const results=new Array(items.length);let next=0;const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;try{results[index]=await worker(items[index]);}catch(error){results[index]={symbol:items[index],error:friendlyError(error)};}}});await Promise.all(workers);return results;}
async function nativeApi(url){
 if(!window.MarketMath)throw new Error("موتور تحلیل بارگذاری نشد. صفحه را یک‌بار تازه کنید.");
 const parsed=new URL(url,location.href),path=parsed.pathname,tf=parsed.searchParams.get("timeframe")||"1h";
 if(!["1h","4h","1d"].includes(tf))throw new Error("بازه زمانی پشتیبانی نمی‌شود.");
 if(path==="/api/scan"){
  const symbols=(parsed.searchParams.get("symbols")||NATIVE_DEFAULT_SYMBOLS.join(",")).split(",").map(s=>s.trim().toUpperCase()).filter(Boolean);
  if(!symbols.length||symbols.length>30||symbols.some(s=>!/^[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}$/.test(s)))throw new Error("فهرست نمادها معتبر نیست.");
  const results=await mapWithLimit(symbols,3,async symbol=>{
   const pair=symbol.replace("/","");
   const safeTicker=async()=>{try{return await publicMarketRequest("ticker/24hr",{symbol:pair});}catch(_){return null;}};
   const safeCandles=async(tf,limit)=>{try{return await fetchNativeCandles(symbol,tf,limit);}catch(_){return null;}};
   const [ticker,c1,c4,c1d]=await Promise.all([safeTicker(),safeCandles("1h",160),safeCandles("4h",120),safeCandles("1d",120)]);
   const series={"1h":c1||[],"4h":c4||[],"1d":c1d||[]};
   const dataErrors=["1h","4h","1d"].filter(tf=>!series[tf].length);
   if(ticker===null&&dataErrors.length===3)throw new Error("داده این نماد موقتاً دریافت نشد");
   const price=Number(ticker&&ticker.lastPrice),change=Number(ticker&&ticker.priceChangePercent),volume=Number(ticker&&ticker.quoteVolume);
   const fallbackPrice=()=>{for(const tf of ["1h","4h","1d"]){if(series[tf].length)return series[tf][series[tf].length-1][4];}return null;};
   const row=Object.assign({
    symbol:symbol,
    price:(Number.isFinite(price)&&price>0)?price:fallbackPrice(),
    change_24h:Number.isFinite(change)?change:null,
    volume_24h:Number.isFinite(volume)?volume:null,
    source:"binance-public"
   }, MarketMath.analyzeSymbol(series));
   if(dataErrors.length){row.partial=true;row.data_errors=dataErrors;}
   if(ticker===null)row.ticker_error=true;
   return row;
  });
  return {timeframe:tf,results:results,source:"binance-public",fetched_at:new Date().toISOString()};
 }
 if(path==="/api/candles"){
  const symbol=parsed.searchParams.get("symbol")||"BTC/USDT",limit=Number(parsed.searchParams.get("limit")||120);
  return {symbol:symbol,timeframe:tf,candles:await fetchNativeCandles(symbol,tf,limit)};
 }
 if(path==="/api/backtest"){
  const symbol=parsed.searchParams.get("symbol")||"BTC/USDT",limit=Number(parsed.searchParams.get("limit")||500),fee=Number(parsed.searchParams.get("fee_pct")||.1),slippage=Number(parsed.searchParams.get("slippage_pct")||.05),position=Number(parsed.searchParams.get("position_pct")||95);
  if(!Number.isFinite(limit)||limit<100||limit>1000||fee<0||fee>2||slippage<0||slippage>1||position<5||position>100)throw new Error("تنظیمات بک‌تست خارج از محدوده مجاز است.");
  const split=MarketMath.splitClosed(await fetchNativeCandles(symbol,tf,limit),tf);
  if(split.closed.length<35)throw new Error("حداقل ۳۵ کندل بسته‌شده برای بک‌تست لازم است.");
  return Object.assign({symbol:symbol,timeframe:tf,open_candle_excluded:split.dropped,method:"تقاطع EMA(12/26) روی کندل بسته‌شده، اجرای سفارش در کندل بعد.",config:{fee_pct:fee,slippage_pct:slippage,position_pct:position}}, MarketMath.runEmaBacktest(split.closed,fee/100,slippage/100,position/100));
 }
 throw new Error("درخواست در نسخه موبایل پشتیبانی نمی‌شود.");
}
async function api(url){if(IS_NATIVE_APP)return nativeApi(url);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),25000);try{const r=await fetch(url,{signal:controller.signal});let d=null;try{d=await r.json();}catch{throw new Error("پاسخ نامعتبر از سرویس برنامه");}if(!r.ok)throw new Error(d&&typeof d.detail==="string"?d.detail:"دریافت اطلاعات ناموفق بود");return d;}catch(error){if(error&&error.name==="AbortError")throw new Error("زمان دریافت داده تمام شد.");throw error;}finally{clearTimeout(timer);}}
const prices=()=>Object.fromEntries(state.rows.filter(x=>Number(x.price)>0).map(x=>[x.symbol,Number(x.price)]));
const priceText=n=>{const x=Number(n);if(!Number.isFinite(x)||x<=0)return "—";const digits=x>=1000?2:x>=1?4:6;return x.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:digits});};
const changeText=n=>{const x=Number(n);if(!Number.isFinite(x))return "—";return (x>0?"+":"")+x.toFixed(2)+"%";};
const compactUsd=n=>{const x=Number(n);if(!Number.isFinite(x)||x<0)return "—";if(x>=1e9)return (x/1e9).toFixed(2)+"B";if(x>=1e6)return (x/1e6).toFixed(2)+"M";if(x>=1e3)return (x/1e3).toFixed(1)+"K";return money(x);};
const confidenceText=v=>v==="high"?"بالا":v==="medium"?"متوسط":"پایین";
function metrics(){const px=prices();let value=0;for(const [s,p] of Object.entries(book.positions))value+=p.amount*(px[s]||p.lastPrice||p.avgPrice)*(1-PAPER_FEE_RATE);const equity=book.cash+value;return {px,value,equity,pnl:equity-book.startingCash-book.externalFlows};}
function isFreshStreamQuote(row){return Boolean(window.MarketStream&&window.MarketStream.isFreshQuote(row,Date.now()));}
function paperMarketFill(row,side){
 if(!isFreshStreamQuote(row))return null;
 const reference=Number(side==="buy"?row.ask:row.bid);
 if(!Number.isFinite(reference)||reference<=0)return null;
 const price=reference*(side==="buy"?1+PAPER_SLIPPAGE_RATE:1-PAPER_SLIPPAGE_RATE);
 return {reference,price,slippage:Math.abs(price-reference),bid:Number(row.bid),ask:Number(row.ask),quoteAt:Number(row.tickerUpdatedAt)};
}
function updateLiveBtcSummary(){
 const btc=state.rows.find(x=>x.symbol==="BTC/USDT");
 if(!btc||!Number.isFinite(Number(btc.price))||Number(btc.price)<=0)return;
 $("btcPrice").textContent="$"+priceText(btc.price);
 $("btcChange").textContent=changeText(btc.change_24h);
 $("btcChange").className=Number(btc.change_24h)>=0?"positive":"negative";
}
function scheduleStreamRender(){
 if(state.marketStreamRenderTimer)return;
 state.marketStreamRenderTimer=setTimeout(()=>{
  state.marketStreamRenderTimer=null;
  const active=document.querySelector(".view.active")?.dataset.page;
  if(active==="markets")renderMarket();
  else if(active==="home"){updateLiveBtcSummary();renderHomeOpportunities();}
  else if(active==="portfolio")renderPortfolio();
  else if(active==="assistant")renderPilot();
  if(state.marketStreamStatus==="connected")$("scanStatus").textContent="فید لحظه‌ای متصل · قیمت‌ها پیوسته به‌روز می‌شوند";
 },700);
}
function stopMarketStream(){
 if(state.marketSocketRetryTimer){clearTimeout(state.marketSocketRetryTimer);state.marketSocketRetryTimer=null;}
 const socket=state.marketSocket;state.marketSocket=null;
 if(socket){socket.onopen=null;socket.onmessage=null;socket.onerror=null;socket.onclose=null;try{if(socket.readyState<2)socket.close();}catch(_){}}
}
function scheduleMarketStreamRetry(){
 if(state.marketSocketRetryTimer||document.hidden||!navigator.onLine||!window.MarketStream)return;
 const delay=state.marketSocketRetryDelay;
 state.marketSocketRetryDelay=Math.min(30000,state.marketSocketRetryDelay*2);
 state.marketSocketRetryTimer=setTimeout(()=>{state.marketSocketRetryTimer=null;startMarketStream();},delay);
 $("scanStatus").textContent="فید لحظه‌ای قطع شد · تلاش دوباره";
}
function shouldRunProtectiveExit(row){
 if(!state.paperPilotRunning||!isPaperMode()||state.pilotCycleBusy)return false;
 const position=book.positions[row.symbol];
 if(!position||!Number.isFinite(Number(position.amount))||Number(position.amount)<=0)return false;
 const rules=normalizePilotSettings(book.pilotSettings);
 const bid=Number(row.bid),price=Number.isFinite(bid)&&bid>0?bid:Number(row.price);
 if(!Number.isFinite(price)||price<=0)return false;
 return (rules.stopLossPct>0&&price<=Number(position.avgPrice)*(1-rules.stopLossPct))||
  (rules.takeProfitPct>0&&price>=Number(position.avgPrice)*(1+rules.takeProfitPct));
}
function updateOpenTradeQuote(row){
 if(!state.trade||state.trade.symbol!==row.symbol||!$("tradeDialog").open)return;
 const fill=paperMarketFill(row,state.trade.side);
 if(!fill){$("confirmTrade").disabled=true;$("tradeEstimate").textContent="قیمت لحظه‌ای معتبر قطع شده؛ سفارش تا دریافت مظنه تازه متوقف است.";return;}
 $("confirmTrade").disabled=false;$("tradePrice").value=String(fill.reference);estimate();
}
function handleMarketStreamMessage(socket,event){
 if(state.marketSocket!==socket)return;
 const update=window.MarketStream.parseTickerMessage(event.data,state.rows.map(row=>row.symbol),Date.now());
 if(!update)return;
 const index=state.rows.findIndex(row=>row.symbol===update.symbol);
 if(index<0)return;
 const next=window.MarketStream.applyTicker(state.rows[index],update);
 if(!next)return;
 state.rows[index]=next;state.marketStreamLastUpdateAt=Date.now();
 updateOpenTradeQuote(next);
 if(shouldRunProtectiveExit(next))runPilotCycle(true,{allowEntries:false});
 scheduleStreamRender();
}
function startMarketStream(){
 if(!window.MarketStream||typeof WebSocket!=="function"){$("scanStatus").textContent="فید لحظه‌ای پشتیبانی نمی‌شود · اسکن دوره‌ای فعال است";return;}
 if(document.hidden||$("applicationShell")?.hidden||!navigator.onLine)return;
 const symbols=window.MarketStream.normalizeSymbols(state.rows.map(row=>row.symbol));
 const url=window.MarketStream.buildCombinedTickerUrl(symbols);
 if(!url)return;
 const key=symbols.join(",");
 if(key!==state.marketSocketSymbolsKey){stopMarketStream();state.marketSocketSymbolsKey=key;state.marketSocketRetryDelay=1000;}
 if(state.marketSocket&&(state.marketSocket.readyState===WebSocket.CONNECTING||state.marketSocket.readyState===WebSocket.OPEN))return;
 try{
  const socket=new WebSocket(url);state.marketSocket=socket;
  socket.onopen=()=>{if(state.marketSocket!==socket)return;state.marketSocketRetryDelay=1000;state.marketStreamStatus="connected";$("scanStatus").textContent="فید لحظه‌ای متصل · قیمت‌ها پیوسته به‌روز می‌شوند";};
  socket.onmessage=event=>handleMarketStreamMessage(socket,event);
  socket.onerror=()=>{if(state.marketSocket===socket)$("scanStatus").textContent="اختلال در فید لحظه‌ای · تلاش برای اتصال دوباره";};
  socket.onclose=()=>{if(state.marketSocket!==socket)return;state.marketSocket=null;state.marketStreamStatus="reconnecting";scheduleMarketStreamRetry();};
 }catch(error){state.marketSocket=null;state.marketStreamStatus="reconnecting";scheduleMarketStreamRetry();}
}
function renderProfile(){const n=book.profile.name||"معامله‌گر";$("welcomeName").textContent=n;$("accountName").textContent=n;$("accountEmail").textContent=book.profile.email||"پروفایل محلی";if($("sidebarAccountName"))$("sidebarAccountName").textContent=n;if($("sidebarAccountEmail"))$("sidebarAccountEmail").textContent=book.profile.email||"حساب این دستگاه";}
function renderPortfolio(){const m=metrics(),keys=Object.keys(book.positions),wins=book.closedTrades.filter(t=>t.pnl>0).length;$("equity").textContent="$"+money(m.equity);$("cash").textContent="$"+money(book.cash);$("totalPnl").textContent=(m.pnl>=0?"+$":"-$")+money(Math.abs(m.pnl));$("totalPnl").className=m.pnl>=0?"positive":"negative";$("pnlPercent").textContent=fa(book.startingCash?m.pnl/book.startingCash*100:0)+"٪ بازده";$("openPositions").textContent=fa(keys.length);$("practiceBalance").textContent="$"+money(book.cash);$("tradeCount").textContent=fa(book.history.filter(t=>t.side==="BUY"||t.side==="SELL").length);$("winCount").textContent=fa(wins);$("winRate").textContent=book.closedTrades.length?fa(wins/book.closedTrades.length*100)+"٪":"—";$("positionCount").textContent=fa(keys.length)+" موقعیت";
$("positions").innerHTML=keys.length?keys.map(s=>{const p=book.positions[s],price=m.px[s]||p.lastPrice||p.avgPrice,pnl=(price-p.avgPrice)*p.amount,risk=normalizePilotSettings(book.pilotSettings),stop=risk.stopLossPct>0?"حد ضرر "+money(p.avgPrice*(1-risk.stopLossPct)):"حد ضرر خاموش",target=risk.takeProfitPct>0?"هدف سود "+money(p.avgPrice*(1+risk.takeProfitPct)):"هدف سود خاموش";return '<div class="position"><div><b>'+esc(s)+'</b><small>میانگین خرید: '+money(p.avgPrice)+'</small><small>قواعد خروج خودکار: '+stop+' · '+target+'</small></div><div style="text-align:left"><b>'+money(p.amount)+' واحد</b><small class="'+(pnl>=0?"positive":"negative")+'">'+(pnl>=0?"+":"")+money(pnl)+' USDT</small></div></div>';}).join(""):'<div class="empty empty-illustrated"><svg class="empty-illustration"><use href="/static/ui-illustrations.svg#portfolio-empty"/></svg><b>هنوز موقعیتی نداری</b><small>پس از انجام یک معامله آزمایشی، دارایی‌ها اینجا نمایش داده می‌شوند.</small></div>';
$("history").innerHTML=book.history.length?[...book.history].reverse().slice(0,10).map(t=>{const label=t.side=="BUY"?"خرید":t.side=="SELL"?"فروش":t.side=="DEMO_DEPOSIT"?"واریز مجازی":"برداشت مجازی";return '<div class="history-item"><div><b>'+label+' '+esc(t.symbol)+'</b><small>'+new Date(t.time).toLocaleString("fa-IR")+'</small></div><div style="text-align:left"><b>'+money(t.amount*t.price)+' USDT</b><small>'+((t.side==="BUY"||t.side==="SELL")?money(t.amount)+" × "+money(t.price)+(t.fee?" · کارمزد "+money(t.fee):""):"ثبت محلی")+'</small></div></div>';}).join(""):'<div class="empty empty-illustrated"><svg class="empty-illustration"><use href="/static/ui-illustrations.svg#portfolio-empty"/></svg><b>تاریخچه خالی است</b><small>معاملات و گردش حساب در این قسمت ثبت می‌شوند.</small></div>';renderPilot();
}

function logPilot(entry){
 if(!Array.isArray(book.pilotLog))book.pilotLog=[];
 book.pilotLog.push({time:new Date().toISOString(),...entry});
 book.pilotLog=book.pilotLog.slice(-60);save();
}
function renderPilot(){
 if(!$("pilotEquity"))return;
 const m=metrics(),pnl=m.pnl,returnPct=book.startingCash?100*pnl/book.startingCash:0;
 const fees=book.history.reduce((sum,item)=>sum+Math.max(0,Number(item.fee)||0),0);
 const fx=Number(book.fxRateToman)||0;
 const toman=n=>fx>0?Math.round(Number(n||0)*fx).toLocaleString("fa-IR")+" تومان":"";
 const positionCount=Object.keys(book.positions).length;
 $("pilotStatus").textContent=state.paperPilotRunning?"فعال":"متوقف";
 $("pilotStatus").classList.toggle("live",!state.paperPilotRunning);
 $("pilotModeLabel").textContent=state.paperPilotRunning?"بررسی خودکار هر ۵ دقیقه":"اجرای دستی / متوقف";
 $("pilotEquity").textContent="$"+money(m.equity);
 $("pilotCash").textContent="$"+money(book.cash);
 $("pilotPnl").textContent=(pnl>=0?"+$":"-$")+money(Math.abs(pnl));
 $("pilotPnl").className=pnl>=0?"positive":"negative";
 $("pilotReturn").textContent=(returnPct>=0?"+":"")+fa(returnPct)+"٪ بازده از سرمایهٔ آغازین";
 $("pilotReturn").className="pilot-return "+(returnPct>=0?"positive":"negative");
 $("pilotFees").textContent="$"+money(fees);
 $("pilotPositions").textContent=fa(positionCount)+" از ۳";
 $("pilotStart").disabled=state.paperPilotRunning;
 $("pilotStop").disabled=!state.paperPilotRunning;
 if(document.activeElement!==$("pilotCapital"))$("pilotCapital").value=String(book.startingCash||INITIAL);
 if(document.activeElement!==$("pilotFxRate"))$("pilotFxRate").value=fx>0?String(fx):"";
 $("pilotTomanPreview").textContent=fx>0?"معادل سرمایهٔ شروع: "+toman(book.startingCash):"برای دیدن معادل تومان، نرخ تبدیل را وارد کن.";
 $("pilotTomanEquity").textContent=fx>0?toman(m.equity):"";
 $("pilotTomanCash").textContent=fx>0?toman(book.cash):"";
 $("pilotTomanPnl").textContent=fx>0?toman(pnl):"";
 const risk=normalizePilotSettings(book.pilotSettings);
 if(document.activeElement!==$("pilotMaxPosition"))$("pilotMaxPosition").value=String(risk.maxPositionPct);
 if(document.activeElement!==$("pilotReserve"))$("pilotReserve").value=String(risk.reservePct);
 if(document.activeElement!==$("pilotStopLoss"))$("pilotStopLoss").value=String(risk.stopLossPct);
 if(document.activeElement!==$("pilotTakeProfit"))$("pilotTakeProfit").value=String(risk.takeProfitPct);
 const logs=Array.isArray(book.pilotLog)?[...book.pilotLog].reverse():[];
 const latest=logs[0];
 if(latest){
  $("pilotDecision").innerHTML="<b>"+esc(latest.title||"تصمیم ثبت‌شده")+"</b><p>"+esc(latest.text||"")+"</p>"+
    (latest.symbol?'<small>'+esc(latest.symbol)+(Number.isFinite(Number(latest.score))?' · امتیاز '+fa(latest.score):"")+'</small>':"");
  $("pilotMessage").textContent=latest.text||"آخرین نوبت تحلیل ثبت شد.";
 }else{
  $("pilotDecision").innerHTML="<b>هنوز تصمیمی ثبت نشده است.</b><p>پس از دریافت قیمت تازه و تاریخچهٔ کافی، دلیل تصمیم اینجا نمایش داده می‌شود.</p>";
 }
 $("pilotLogCount").textContent=fa(logs.length)+" مورد";
 $("pilotLog").innerHTML=logs.length?logs.slice(0,10).map(item=>{
  const label=item.type==="trade"?(item.side==="BUY"?"خرید آزمایشی":"فروش آزمایشی"):"تحلیل";
  const amount=item.amount?'<small>'+fa(item.amount)+' واحد · قیمت '+money(item.price)+' · کارمزد '+money(item.fee||0)+' USDT</small>':"";
  return '<div class="pilot-log-item"><div><b>'+label+(item.symbol?" · "+esc(item.symbol):"")+'</b><small>'+new Date(item.time).toLocaleString("fa-IR")+'</small><p>'+esc(item.text||"")+'</p>'+amount+'</div></div>';
 }).join(""):'<div class="empty-state">هنوز فعالیتی ثبت نشده است.</div>';
}
function executePilotAction(action){
 const side=action.side,symbol=action.symbol,price=Number(action.price),amount=Number(action.amount);
 if(!["BUY","SELL"].includes(side)||!Number.isFinite(price)||price<=0||!Number.isFinite(amount)||amount<=0)return false;
 const gross=price*amount,fee=gross*PAPER_FEE_RATE,time=new Date().toISOString();
 let p=book.positions[symbol];
 if(side==="BUY"){
  const debit=gross+fee;if(debit>book.cash+1e-8)return false;
  if(!p)p=book.positions[symbol]={amount:0,avgPrice:0,lastPrice:price};
  const nextAmount=p.amount+amount;p.avgPrice=(p.avgPrice*p.amount+debit)/nextAmount;
  p.amount=nextAmount;p.lastPrice=price;book.cash-=debit;
 }else{
  if(!p||amount>p.amount+1e-8)return false;
  const soldAmount=Math.min(amount,p.amount),net=gross-fee;
  const realized=net-p.avgPrice*soldAmount;
  book.closedTrades.push({symbol,pnl:realized,amount:soldAmount,price,fee,time,exitReason:action.exitReason||"signal"});
  book.cash+=net;p.amount-=soldAmount;p.lastPrice=price;if(p.amount<1e-10)delete book.positions[symbol];
 }
 book.history.push({side,symbol,price,amount,fee,time,source:"pilot",exitReason:action.exitReason||"",reason:action.reason||""});
 book.history=book.history.slice(-200);book.closedTrades=book.closedTrades.slice(-500);
 logPilot({type:"trade",side,symbol,amount,price,fee,score:action.score,title:side==="BUY"?"خرید آزمایشی خودکار":"فروش آزمایشی خودکار",text:action.reason||"ثبت طبق قواعد موتور محلی."});
 return true;
}
function runPilotCycle(silent=true,options={}){
 if(!isPaperMode()){if(!silent)notify("ابتدا حالت آزمایشی را فعال کن.");return false;}
 if(state.pilotCycleBusy)return false;
 if(!window.PaperPilot){$("pilotMessage").textContent="موتور تصمیم‌گیری محلی بارگذاری نشد.";return false;}
 state.pilotCycleBusy=true;
 try{
  const m=metrics(),peak=Math.max(Number(book.pilotPeakEquity)||Number(book.startingCash)||INITIAL,m.equity);
  book.pilotPeakEquity=peak;
  const drawdown=peak>0?(peak-m.equity)/peak:0;
  if(drawdown>=0.15){
   state.paperPilotRunning=false;
   logPilot({type:"decision",title:"توقف حفاظتی",text:"افت حساب از اوج ثبت‌شده به ۱۵٪ رسید؛ مدیریت خودکار برای جلوگیری از ادامهٔ شبیه‌سازی متوقف شد."});
   renderPortfolio();renderPilot();if(!silent)notify("توقف حفاظتی فعال شد؛ افت حساب به ۱۵٪ رسید.");return false;
  }
  const result=window.PaperPilot.evaluateCycle({
   rows:state.rows,positions:book.positions,cash:book.cash,equity:m.equity,
   settings:{...book.pilotSettings,feeRate:PAPER_FEE_RATE,slippageRate:PAPER_SLIPPAGE_RATE,minimumOrderUsdt:10,maxPositions:3},
   allowEntries:options.allowEntries!==false
  });
  let completed=0;for(const action of result.actions){if(executePilotAction(action))completed++;}
  const title=completed?"تصمیم و معاملهٔ آزمایشی ثبت شد":result.status==="insufficient_data"?"دادهٔ کافی نیست":"بدون معامله";
  logPilot({type:"decision",title,text:result.reason+(result.notes&&result.notes.length?" "+result.notes.join(" "):""),score:result.actions.length?result.actions[0].score:undefined});
  save();renderPortfolio();renderPilot();
  if(!silent)notify(completed?completed+" معاملهٔ آزمایشی ثبت شد.":result.reason);
  return completed>0;
 }catch(error){
  console.warn("Paper pilot cycle failed",error);$("pilotMessage").textContent="اجرای نوبت آزمایشی ناموفق بود؛ موجودی تغییر نکرد.";
  if(!silent)notify("اجرای موتور آزمایشی ناموفق بود.");return false;
 }finally{state.pilotCycleBusy=false;renderPilot();}
}
function savePilotSettings(){
 const maxPositionPct=Number($("pilotMaxPosition").value),reservePct=Number($("pilotReserve").value),stopLossPct=Number($("pilotStopLoss").value),takeProfitPct=Number($("pilotTakeProfit").value);
 const allowed=normalizePilotSettings({maxPositionPct,reservePct,stopLossPct,takeProfitPct});
 if(allowed.maxPositionPct!==maxPositionPct||allowed.reservePct!==reservePct||allowed.stopLossPct!==stopLossPct||allowed.takeProfitPct!==takeProfitPct){notify("یکی از تنظیمات مدیریت ریسک معتبر نیست.");return;}
 book.pilotSettings=allowed;
 logPilot({type:"decision",title:"قواعد مدیریت ریسک ذخیره شد",text:"حد ضرر: "+(stopLossPct?fa(stopLossPct*100)+"٪":"خاموش")+" · هدف سود: "+(takeProfitPct?fa(takeProfitPct*100)+"٪":"خاموش")+" · این قواعد فقط هنگام روشن‌بودن مدیریت خودکار و پس از دریافت قیمت تازه بررسی می‌شوند."});
 renderPortfolio();renderPilot();notify("قواعد مدیریت ریسک بدون تغییر موجودی ذخیره شد.");
}
function applyPilotCapital(){
 const amount=Number($("pilotCapital").value),maxPositionPct=Number($("pilotMaxPosition").value),reservePct=Number($("pilotReserve").value),stopLossPct=Number($("pilotStopLoss").value),takeProfitPct=Number($("pilotTakeProfit").value),fx=Number($("pilotFxRate").value)||0;
 if(!Number.isFinite(amount)||amount<50||amount>10000000){notify("سرمایهٔ آغازین باید بین ۵۰ تا ۱۰٬۰۰۰٬۰۰۰ تتر مجازی باشد.");return;}
 if(![0.10,0.15,0.20].includes(maxPositionPct)||![0.10,0.15,0.20].includes(reservePct)||![0,0.02,0.03,0.05,0.08].includes(stopLossPct)||![0,0.04,0.06,0.08,0.12].includes(takeProfitPct)){notify("تنظیمات مدیریت سرمایه معتبر نیست.");return;}
 if(!Number.isFinite(fx)||fx<0||fx>1000000000){notify("نرخ تبدیل معتبر نیست.");return;}
 if(!confirm("با اعمال سرمایهٔ جدید، تمام موقعیت‌ها، معاملات و گزارش‌های فعلی حساب آزمایشی پاک می‌شوند. ادامه می‌دهی؟"))return;
 const profile=book.profile;state.paperPilotRunning=false;state.pilotRunOncePending=false;book=fresh();book.profile=profile;book.cash=amount;book.startingCash=amount;book.pilotPeakEquity=amount;book.pilotSettings={maxPositionPct,reservePct,stopLossPct,takeProfitPct};book.fxRateToman=fx;save();renderProfile();renderPortfolio();renderPilot();notify("حساب آزمایشی تازه با سرمایهٔ مجازی تنظیم شد.");
}
function startPaperPilot(){
 if(!isPaperMode())applyMode("paper");state.paperPilotRunning=true;renderPilot();
 const ready=state.rows.some(row=>window.PaperPilot&&window.PaperPilot.decisionReady(row));
 if(!ready){$("pilotMessage").textContent="در حال دریافت دادهٔ تازه؛ پس از آماده‌شدن داده‌ها اولین تصمیم اجرا می‌شود.";scan(true);return;}
 runPilotCycle(false);
}
function runPilotOnce(){
 if(!isPaperMode())applyMode("paper");
 if(!state.rows.some(row=>window.PaperPilot&&window.PaperPilot.decisionReady(row))){state.pilotRunOncePending=true;$("pilotMessage").textContent="برای تحلیل، دادهٔ تازه دریافت می‌شود؛ پس از پایان اسکن فقط یک تصمیم اجرا خواهد شد.";scan(true);return;}
 state.pilotRunOncePending=false;runPilotCycle(false);
}
function stopPaperPilot(){
 state.paperPilotRunning=false;state.pilotRunOncePending=false;
 logPilot({type:"decision",title:"مدیریت خودکار متوقف شد",text:"ربات دیگر معاملهٔ آزمایشی جدیدی انجام نمی‌دهد؛ موقعیت‌های باز در حساب مجازی باقی می‌مانند."});
 renderPilot();notify("مدیریت خودکار متوقف شد.");
}

function signalText(signal){
 return signal==="BUY"?"بررسی ورود":signal==="SELL"?"روند نزولی":"فعلاً صبر";
}
function tfChips(row){
 const scores=row.timeframe_scores||{};
 const chip=(key,label)=>{const v=Number(scores[key]||0);const cls=v>0?"up":v<0?"down":"flat";return '<i class="'+cls+'">'+label+'</i>';};
 return '<span class="tf-chips">'+chip("1h","۱س")+chip("4h","۴س")+chip("1d","۱ر")+'</span>';
}
function detailBlock(x){
 const h=(x.timeframes&&x.timeframes["1h"])||{};
 const fmt=v=>v==null||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:4});
 const reasons=(x.reasons||[]).map(r=>"<li>"+esc(r)+"</li>").join("");
 const when=h.last_closed_time?new Date(h.last_closed_time).toLocaleString("fa-IR"):"—";
 const atrPct=x.atr_pct==null?"—":Number(x.atr_pct).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+"٪";
 const volRatio=x.volume_ratio_20==null?"—":Number(x.volume_ratio_20).toLocaleString("en-US",{minimumFractionDigits:1,maximumFractionDigits:1})+"×";
 const tfLabels={"1h":"یک‌ساعته","4h":"چهارساعته","1d":"روزانه"};
 const partialNote=(x.partial&&Array.isArray(x.data_errors)&&x.data_errors.length)
   ?'<p class="metric-line partial-note">نکته داده: بخش‌های '+x.data_errors.map(tf=>tfLabels[tf]||tf).join(" و ")+' در این نوبت دریافت نشد؛ تحلیل همان‌ها «داده کافی نیست» می‌شود.</p>'
   :"";
 return '<details class="market-detail"><summary>جزئیات محاسبه</summary><p class="metric-line">RSI ۱۴ یک‌ساعته '+fmt(x.rsi)+' · EMA12 '+fmt(h.ema_fast)+' · EMA26 '+fmt(h.ema_slow)+' · MACD '+fmt(h.macd_hist)+'</p><p class="metric-line">حجم ۲۴س '+compactUsd(x.volume_24h)+' · ATR(14) یک‌ساعته '+atrPct+' · نسبت حجم '+volRatio+' · اطمینان '+confidenceText(x.confidence)+'</p><p class="metric-line">آخرین کندل بسته '+when+'</p>'+partialNote+(reasons?'<ul class="reason-list">'+reasons+'</ul>':'')+'<p class="metric-line">ترکیب امتیاز: ۲۵٪ یک‌ساعته، ۳۵٪ چهارساعته، ۴۰٪ روزانه. توصیه مالی نیست.</p></details>';
}
function renderHomeOpportunities(){
  const host=$("homeOpportunities");
  if(!host)return;
  const valid=state.rows.filter(x=>!x.error&&!x.stale);
  if(!valid.length){
    const stale=state.rows.some(x=>x.stale);
    const failed=state.rows.some(x=>x.error);
    const heading=stale?"آخرین داده‌ها ذخیره شده‌اند":failed?"داده بازار دریافت نشد":"در حال دریافت داده‌های بازار";
    const note=stale
      ?"داده‌های ذخیره‌شده فقط برای مشاهده هستند. برای دیدن وضعیت تازه، اتصال را بررسی و دوباره اسکن کن."
      :failed?"اتصال را بررسی کنید و دوباره تلاش کنید.":"قیمت و تاریخچه بازار پس از اتصال نمایش داده می‌شود.";
    host.innerHTML='<div class="empty-state"><svg class="empty-illustration"><use href="/static/ui-illustrations.svg#market-empty"/></svg><b>'+heading+'</b><small>'+note+'</small></div>';
    return;
  }
  const entries=valid.filter(x=>x.signal==="BUY").sort((a,b)=>b.score-a.score).slice(0,3);
  const heldSymbols=new Set(Object.keys(book.positions));
  const exits=valid.filter(x=>x.signal==="SELL"&&heldSymbols.has(x.symbol)).sort((a,b)=>a.score-b.score).slice(0,3);
  const cards=[];
  for(const x of entries){
    cards.push('<article class="opportunity-card entry"><div class="opportunity-top"><div class="opportunity-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>$'+priceText(x.price)+'</small></div></div><span class="opportunity-label">شرایط مثبت برای بررسی</span></div><div class="opportunity-bottom">'+tfChips(x)+'<span class="score-value">امتیاز '+(Number(x.score)>0?"+":"")+fa(x.score)+'</span></div><button class="text-action" type="button" data-open-symbol="'+esc(x.symbol)+'">بررسی جزئیات ←</button></article>');
  }
  for(const x of exits){
    cards.push('<article class="opportunity-card exit"><div class="opportunity-top"><div class="opportunity-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>$'+priceText(x.price)+'</small></div></div><span class="opportunity-label">بازبینی موقعیت مجازی</span></div><div class="opportunity-bottom">'+tfChips(x)+'<span class="score-value">امتیاز '+fa(x.score)+'</span></div><button class="text-action" type="button" data-open-symbol="'+esc(x.symbol)+'">بررسی جزئیات ←</button></article>');
  }
  if(!cards.length){
    const hasPositions=heldSymbols.size>0;
    host.innerHTML='<div class="empty-state"><svg class="empty-illustration"><use href="/static/ui-illustrations.svg#market-empty"/></svg><b>فعلاً سیگنال هم‌جهت و قوی پیدا نشد</b><small>'+(hasPositions?"موقعیت‌های مجازی فعلی نیاز به بازبینی دارند. ":"")+'تا شکل‌گیری شرایط روشن‌تر، فقط بازار را زیر نظر بگیر.</small></div>';
  }else host.innerHTML=cards.join("");
  host.querySelectorAll("[data-open-symbol]").forEach(button=>button.addEventListener("click",()=>{
    navigateTab("markets");
    $("symbolFilter").value=button.dataset.openSymbol;
    renderMarket();
  }));
}
function renderMarket(){
  const q=$("symbolFilter").value.trim().toUpperCase();
  const rows=state.rows.filter(x=>!q||String(x.symbol||"").toUpperCase().includes(q));
  const host=$("marketRows");
  host.innerHTML=rows.length?rows.map(x=>{
    if(x.error&&!isFreshStreamQuote(x))return '<article class="market-item"><div class="market-asset"><span class="coin-mark">!</span><div><b>'+esc(x.symbol)+'</b><small class="negative">'+esc(x.error)+'</small></div></div></article>';
    const change=Number(x.change_24h),signal=x.signal||"HOLD",score=Number(x.score||0);
    const changeClass=Number.isFinite(change)?(change>=0?"positive":"negative"):"";
    const quoteFresh=isFreshStreamQuote(x);
    const staleBadge=x.stale&&!quoteFresh?'<span class="stale-label">دادهٔ تحلیل ذخیره‌شده</span>':"";
    const quoteLine=quoteFresh?'<small class="market-quotes">بهترین خرید: $'+priceText(x.bid)+' · بهترین فروش: $'+priceText(x.ask)+'</small>':'<small class="market-quotes muted">در انتظار مظنهٔ لحظه‌ای</small>';
    const disabled=quoteFresh?"":' disabled title="برای سفارش تمرینی، مظنهٔ خرید/فروش لحظه‌ای لازم است"';
    const tradeActions=isPaperMode()
      ? '<div class="trade-buttons"><button data-side="buy" data-symbol="'+esc(x.symbol)+'"'+disabled+'>تمرین خرید</button><button data-side="sell" data-symbol="'+esc(x.symbol)+'"'+disabled+'>تمرین فروش</button></div>'
      : '<div class="market-readonly">بازار زنده · فقط مشاهده</div>';
    return '<article class="market-item"><div class="market-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>RSI یک‌ساعته: '+(x.rsi??"—")+' · امتیاز '+(score>0?"+":"")+fa(score)+' '+staleBadge+'</small></div></div><div class="market-price"><b>$'+priceText(x.price)+'</b><small class="'+changeClass+'">'+changeText(x.change_24h)+'</small>'+quoteLine+'</div><div class="market-bottom"><div class="market-analysis"><span class="signal '+esc(signal)+'">'+signalText(signal)+'</span>'+tfChips(x)+'</div>'+tradeActions+'</div>'+detailBlock(x)+'</article>';
  }).join(""):'<div class="empty-state"><svg class="empty-illustration"><use href="/static/ui-illustrations.svg#market-empty"/></svg><b>موردی پیدا نشد</b><small>عبارت جست‌وجو را تغییر بده یا بازار را دوباره اسکن کن.</small></div>';
  host.querySelectorAll("[data-side]").forEach(button=>{
    if(!button.disabled)button.addEventListener("click",()=>openTrade(button.dataset.side,button.dataset.symbol));
  });
}
function drawChart(candles){const host=$("priceChart");const rows=window.MarketMath?MarketMath.cleanCandles(candles):(Array.isArray(candles)?candles:[]);if(!window.LightweightCharts||rows.length<2){if(state.chart){state.chart.remove();state.chart=null;}host.innerHTML='<div class="chart-placeholder">نمودار پس از دریافت کندل معتبر نمایش داده می‌شود.</div>';return;}host.innerHTML="";if(state.chartObserver){state.chartObserver.disconnect();state.chartObserver=null;}if(state.chart){state.chart.remove();state.chart=null;}const height=host.clientHeight||178;try{state.chart=LightweightCharts.createChart(host,{width:host.clientWidth||320,height:height,layout:{background:{color:"transparent"},textColor:"#91a4ba"},grid:{vertLines:{color:"#1b2b3e"},horzLines:{color:"#1b2b3e"}},rightPriceScale:{borderColor:"#26394e"},timeScale:{borderColor:"#26394e",timeVisible:true}});const series=state.chart.addCandlestickSeries({upColor:"#47d6a0",downColor:"#ff7184",borderVisible:false,wickUpColor:"#47d6a0",wickDownColor:"#ff7184"});const data=[];let last=0;for(const c of rows){const time=Math.floor(Number(c[0])/1000);if(!Number.isFinite(time)||time<=last)continue;last=time;data.push({time:time,open:Number(c[1]),high:Number(c[2]),low:Number(c[3]),close:Number(c[4])});}if(data.length<2)throw new Error("short");series.setData(data);state.chart.timeScale().fitContent();if(window.ResizeObserver){state.chartObserver=new ResizeObserver(()=>{if(state.chart)state.chart.applyOptions({width:host.clientWidth,height:host.clientHeight||178});});state.chartObserver.observe(host);}}catch(error){if(state.chart){state.chart.remove();state.chart=null;}host.innerHTML='<div class="chart-placeholder">نمودار این داده قابل رسم نیست.</div>';console.warn("chart",error);}}
function openTrade(side,symbol){
 if(!isPaperMode()){notify("برای معامله شبیه‌سازی‌شده، حالت آزمایشی را فعال کن.");return;}
 const row=state.rows.find(x=>x.symbol===symbol),fill=paperMarketFill(row,side);
 if(!fill){notify("برای سفارش تمرینی، اتصال قیمت لحظه‌ای و مظنهٔ معتبر خرید/فروش لازم است.");return;}
 state.trade={side,symbol};
 $("dialogTitle").textContent=(side==="buy"?"خرید آزمایشی ":"فروش آزمایشی ")+symbol;
 $("tradePrice").readOnly=true;$("tradePrice").value=String(fill.reference);
 $("tradeAmount").value="";$("confirmTrade").disabled=false;estimate();$("tradeDialog").showModal();
}
function estimate(){
 if(!state.trade)return;
 const row=state.rows.find(x=>x.symbol===state.trade.symbol),fill=paperMarketFill(row,state.trade.side);
 const amount=Number($("tradeAmount").value);
 if(!fill){$("confirmTrade").disabled=true;$("tradeEstimate").textContent="مظنهٔ لحظه‌ای در دسترس نیست؛ سفارش متوقف شد.";return;}
 $("confirmTrade").disabled=false;$("tradePrice").value=String(fill.reference);
 if(!Number.isFinite(amount)||amount<=0){$("tradeEstimate").textContent="مرجع قیمت: $"+priceText(fill.reference)+" · لغزش تخمینی ۰٫۰۵٪ · کارمزد ۰٫۱٪";return;}
 const gross=fill.price*amount,fee=gross*PAPER_FEE_RATE,spreadPct=(fill.ask-fill.bid)/((fill.ask+fill.bid)/2)*100;
 $("tradeEstimate").textContent="قیمت اجرای تخمینی: $"+priceText(fill.price)+" · ارزش: $"+money(gross)+" · کارمزد: $"+money(fee)+" · فاصله خرید/فروش: "+spreadPct.toFixed(3)+"٪ · لغزش ۰٫۰۵٪";
}
function executeTrade(){
 if(!isPaperMode()){notify("حالت بازار زنده فقط برای مشاهده است.");return;}
 if(!state.trade)return;
 const {side,symbol}=state.trade,row=state.rows.find(x=>x.symbol===symbol),fill=paperMarketFill(row,side),amount=Number($("tradeAmount").value);
 if(!fill){notify("مظنهٔ بازار منقضی یا قطع شده است؛ برای جلوگیری از قیمت‌گذاری قدیمی، سفارش ثبت نشد.");return;}
 if(!Number.isFinite(amount)||amount<=0){notify("مقدار باید بزرگ‌تر از صفر باشد.");return;}
 const price=fill.price,total=price*amount,fee=total*PAPER_FEE_RATE;let p=book.positions[symbol];
 if(side==="buy"){
  const debit=total+fee;if(debit>book.cash){notify("با احتساب کارمزد ۰٫۱٪، موجودی مجازی کافی نیست.");return;}
  if(!p)p=book.positions[symbol]={amount:0,avgPrice:0,lastPrice:price};
  const n=p.amount+amount;p.avgPrice=(p.avgPrice*p.amount+debit)/n;p.amount=n;p.lastPrice=price;book.cash-=debit;
 }else{
  if(!p||amount>p.amount+1e-10){notify("مقدار دارایی برای فروش کافی نیست.");return;}
  const pnl=(total-fee)-p.avgPrice*amount;
  book.closedTrades.push({symbol,pnl,amount,price,fee,time:new Date().toISOString(),exitReason:"manual"});
  p.amount-=amount;p.lastPrice=price;book.cash+=total-fee;if(p.amount<1e-10)delete book.positions[symbol];
 }
 const time=new Date().toISOString();
 book.history.push({side,symbol,price,amount,fee,time,source:"paper-market-stream",referencePrice:fill.reference,bid:fill.bid,ask:fill.ask,slippage:fill.slippage,quoteAt:new Date(fill.quoteAt).toISOString()});
 book.history=book.history.slice(-200);book.closedTrades=book.closedTrades.slice(-500);
 save();renderPortfolio();$("tradeDialog").close();notify("معاملهٔ مجازی با مظنهٔ لحظه‌ای ثبت شد.");
}
function openCash(action){if(!isPaperMode()){notify("مدیریت موجودی فقط در حالت آزمایشی فعال است.");return;}state.cashAction=action;$("cashTitle").textContent=action==="deposit"?"واریز مجازی":"برداشت مجازی";$("cashAmount").value="";$("cashDialog").showModal();}
function executeCash(){if(!isPaperMode()){notify("مدیریت موجودی فقط در حالت آزمایشی فعال است.");return;}const amount=Number($("cashAmount").value);if(!Number.isFinite(amount)||amount<=0){notify("مبلغ معتبر وارد کنید.");return;}if(state.cashAction==="withdraw"&&amount>book.cash){notify("موجودی آزاد کافی نیست.");return;}const deposit=state.cashAction==="deposit";book.cash+=deposit?amount:-amount;book.externalFlows+=deposit?amount:-amount;book.history.push({side:deposit?"DEMO_DEPOSIT":"DEMO_WITHDRAW",symbol:"USDT",price:1,amount,time:new Date().toISOString()});save();renderPortfolio();$("cashDialog").close();notify("موجودی مجازی تغییر کرد.");}
async function scan(silent=false){
  if(state.scanning){state.scanAgain=true;return;}
  state.scanning=true;
  const button=$("scanBtn");
  if(button)button.disabled=true;
  $("scanStatus").textContent="در حال دریافت و مقایسه داده‌ها…";
  try{
    const tf=$("timeframe").value;
    const d=await api("/api/scan?timeframe="+encodeURIComponent(tf));
    const incoming=Array.isArray(d.results)?d.results:[];
    const previousRows=state.dataTimeframe===tf?state.rows:[];
    state.rows=window.MarketCache
      ?window.MarketCache.merge(previousRows,incoming,Date.now())
      :incoming;
    state.dataTimeframe=tf;
    if(window.MarketCache)window.MarketCache.save(state.rows,tf,d.source);
    startMarketStream();
    renderMarket();renderHomeOpportunities();renderPortfolio();
    if(state.paperPilotRunning||state.pilotRunOncePending){const silent=state.paperPilotRunning;state.pilotRunOncePending=false;runPilotCycle(silent);}

    const btc=state.rows.find(x=>x.symbol==="BTC/USDT");
    if(btc&&!btc.error){
      const change=Number(btc.change_24h);
      $("btcPrice").textContent=Number.isFinite(Number(btc.price))?"$"+priceText(btc.price):"—";
      $("btcChange").textContent=changeText(btc.change_24h);
      $("btcChange").className=Number.isFinite(change)?(change>=0?"positive":"negative"):"";
      $("btcSignal").textContent=btc.stale?"داده ذخیره‌شده":signalText(btc.signal);
      if(!btc.stale){
        try{
          const candles=await api("/api/candles?symbol=BTC%2FUSDT&timeframe="+encodeURIComponent(tf));
          drawChart(candles.candles);
          $("chartTimeframe").textContent=$("timeframe").selectedOptions[0].textContent;
        }catch(chartError){console.warn("BTC chart could not refresh",chartError);}
      }
    }

    const freshCount=state.rows.filter(x=>!x.error&&!x.stale).length;
    const staleCount=state.rows.filter(x=>!x.error&&x.stale).length;
    const failedCount=state.rows.filter(x=>x.error).length;
    const source=d.source==="binance-public"?"داده عمومی Binance":"داده بازار";
    if(freshCount){
      state.lastScanAt=Date.now();
      const stamp=new Date(state.lastScanAt).toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"});
      $("lastScanAt").textContent="آخرین دریافت تازه: "+stamp+" · "+source+" · محاسبه بر پایه کندل بسته";
      $("scanStatus").textContent=staleCount
        ?freshCount+" نماد تازه · "+staleCount+" نماد با داده ذخیره‌شده"
        :freshCount+" رمزارز به‌روز شد";
      if(!silent)notify(staleCount
        ?"بخشی از بازار به‌روز نشد؛ داده قبلی برای مشاهده نگه داشته شد."
        :"تحلیل بازار به‌روزرسانی شد.");
    }else if(staleCount){
      $("scanStatus").textContent="اتصال تازه برقرار نشد · داده ذخیره‌شده";
      const times=state.rows.filter(x=>x.stale&&Number(x.updatedAt)>0).map(x=>Number(x.updatedAt));
      const last=times.length?Math.max(...times):0;
      $("lastScanAt").textContent=last
        ?"آخرین داده معتبر: "+new Date(last).toLocaleString("fa-IR")+" · فقط مشاهده"
        :"داده ذخیره‌شده در دسترس است · فقط مشاهده";
      if(!silent)notify("داده تازه دریافت نشد؛ آخرین اطلاعات سالم فقط برای مشاهده نمایش داده می‌شود.");
    }else{
      $("scanStatus").textContent=failedCount
        ?"داده بازار دریافت نشد"
        :"پاسخ معتبری از بازار دریافت نشد";
      if(!silent)notify("داده بازار دریافت نشد. اتصال را بررسی و دوباره تلاش کن.");
    }
  }catch(error){
    if(state.pilotRunOncePending){state.pilotRunOncePending=false;$("pilotMessage").textContent="دادهٔ تازه دریافت نشد؛ این نوبت بدون معامله پایان یافت.";} 
    const failedTimeframe=$("timeframe").value;
    if(state.dataTimeframe===failedTimeframe){
      if(window.MarketCache){
        state.rows=window.MarketCache.merge(state.rows,[],Date.now());
        window.MarketCache.save(state.rows,failedTimeframe,"cached");
      }
    }else{
      state.rows=[];
      state.dataTimeframe=failedTimeframe;
    }
    renderMarket();renderHomeOpportunities();renderPortfolio();
    const staleCount=state.rows.filter(x=>!x.error&&x.stale).length;
    $("scanStatus").textContent=staleCount
      ?"اتصال ناموفق · داده ذخیره‌شده"
      :"اتصال به داده بازار ناموفق بود";
    if(staleCount){
      $("lastScanAt").textContent="آخرین داده معتبر برای مشاهده نگه داشته شده است.";
    }
    if(!silent)notify(staleCount
      ?"اتصال برقرار نشد؛ داده قدیمی فقط برای مشاهده است."
      :friendlyError(error));
  }finally{
    state.scanning=false;
    if(button)button.disabled=false;
    if(state.scanAgain){
      state.scanAgain=false;
      scan(true);
    }
  }
}
async function runBacktest(){const button=$("backtestBtn");button.disabled=true;$("backtestStatus").textContent="دریافت تاریخچه و شبیه‌سازی معاملات…";$("backtestResults").innerHTML='<div class="chart-placeholder">در حال محاسبه…</div>';try{const symbol=$("backtestSymbol").value,tf=$("timeframe").value;const d=await api("/api/backtest?symbol="+encodeURIComponent(symbol)+"&timeframe="+encodeURIComponent(tf));const m=d.metrics;const val=(v)=>v===null?"—":Number(v).toFixed(2);const edge=Number(m.total_return_pct)-Number(m.buy_hold_return_pct);$("backtestStatus").textContent=d.candles_used+" کندل بسته‌شده · کارمزد "+d.config.fee_pct+"٪ · لغزش "+d.config.slippage_pct+"٪"+(d.open_candle_excluded?" · کندل باز آخر حذف شد":"");const pnlClass=m.net_profit>=0?"positive":"negative";const cells=[["بازده کل",val(m.total_return_pct)+"٪"],["سود/زیان خالص",(m.net_profit>=0?"+":"")+money(m.net_profit)+" USDT"],["تعداد معاملات",fa(m.trade_count)],["نرخ برد",val(m.win_rate_pct)+"٪"],["حداکثر افت سرمایه",val(m.max_drawdown_pct)+"٪"],["Profit Factor",m.profit_factor===null?"—":val(m.profit_factor)],["کارمزد پرداختی",money(m.fees_paid)+" USDT"],["بازده خرید و نگهداری",val(m.buy_hold_return_pct)+"٪"],["اختلاف با خرید و نگهداری",(Number.isFinite(edge)?(edge>=0?"+":"")+edge.toFixed(2):"—")+" واحد"]];const trades=d.trades.length?'<div class="table-wrap backtest-trades"><table><thead><tr><th>ورود</th><th>خروج</th><th>قیمت ورود</th><th>قیمت خروج</th><th>سود/زیان</th></tr></thead><tbody>'+d.trades.slice(-12).reverse().map(t=>'<tr><td>'+new Date(t.entry_time*1000).toLocaleDateString("fa-IR")+'</td><td>'+new Date(t.exit_time*1000).toLocaleDateString("fa-IR")+'</td><td>'+money(t.entry_price)+'</td><td>'+money(t.exit_price)+'</td><td class="'+(t.pnl>=0?"positive":"negative")+'">'+(t.pnl>=0?"+":"")+money(t.pnl)+'</td></tr>').join("")+'</tbody></table></div>':'<div class="empty">در این بازه هیچ معامله‌ای بر اساس قوانین استراتژی ایجاد نشد.</div>';$("backtestResults").innerHTML='<div class="backtest-metrics">'+cells.map(([k,v])=>'<div class="backtest-metric"><small>'+k+'</small><b class="'+(k==="سود/زیان خالص"?pnlClass:"")+'">'+v+'</b></div>').join("")+'</div>'+trades;}catch(e){$("backtestStatus").textContent=e.message;$("backtestResults").innerHTML='<div class="empty negative">'+esc(e.message)+'</div>';}finally{button.disabled=false;}}
function setBinanceStatus(message,tone="neutral"){
 const host=$("binanceStatus");
 if(host){host.textContent=message;host.dataset.tone=tone;}
 const dialogStatus=$("binanceConnectDialogStatus");
 if(dialogStatus&&$("binanceConnectDialog")?.open){dialogStatus.textContent=message;dialogStatus.dataset.tone=tone;}
}
function updateBinanceConnectionUi(connected,verified=false){
 const connect=$("connectBinanceBtn"),refresh=$("refreshBinanceBtn"),remove=$("disconnectBinanceBtn");
 if(connect){connect.hidden=false;connect.textContent=connected?"تعویض کلیدهای API":"اتصال حساب فقط‌خواندنی";}
 if(refresh)refresh.hidden=!connected;
 if(remove)remove.hidden=!connected;
 const badge=$("privateExchangeState");
 if(badge){badge.textContent=connected?(verified?"فقط‌خواندنی تأیید شد":"کلید ذخیره‌شده"):"متصل نیست";badge.classList.toggle("local",connected);badge.classList.toggle("pending",!connected);}
 const description=$("privateExchangeDescription");
 if(description)description.textContent=connected?(verified?"Binance مجوز Read را تأیید کرده است؛ موجودی Spot فقط برای مشاهده دریافت می‌شود.":"کلید روی دستگاه است؛ هنوز تأیید دسترسی حساب کامل نشده است."):"اتصال Binance فقط‌خواندنی در نسخه اندروید، اختیاری است.";
}
function formatAssetAmount(value){
 const number=Number(value);
 return Number.isFinite(number)?number.toLocaleString("en-US",{maximumFractionDigits:12}):String(value??"—");
}
function renderBinanceBalances(result){
 const host=$("binanceBalances");
 if(!host)return;
 host.replaceChildren();
 const rows=Array.isArray(result?.balances)?result.balances:[];
 if(!rows.length){
  const empty=document.createElement("p");empty.className="helper";empty.textContent="در کیف پول Spot دارایی با موجودی غیرصفر پیدا نشد.";host.appendChild(empty);
 }else{
  rows.forEach(item=>{
   const row=document.createElement("div");row.className="exchange-balance-row";
   const asset=document.createElement("b");asset.className="exchange-balance-asset";asset.textContent=String(item.asset||"—");
   const total=document.createElement("strong");total.textContent=formatAssetAmount(item.total);
   const detail=document.createElement("small");detail.textContent="آزاد: "+formatAssetAmount(item.free)+" · قفل‌شده: "+formatAssetAmount(item.locked);
   const values=document.createElement("div");values.className="exchange-balance-values";values.append(total,detail);
   row.append(asset,values);host.appendChild(row);
  });
 }
 host.hidden=false;
}
async function refreshBinanceAccount(){
 const exchange=window.MarketPilotExchange;
 if(!IS_ANDROID_NATIVE_APP||!exchange){setBinanceStatus("اتصال حساب خصوصی فقط در نسخه APK اندروید پشتیبانی می‌شود.","warning");return;}
 const button=$("refreshBinanceBtn");
 if(button){button.disabled=true;button.textContent="در حال دریافت…";}
 setBinanceStatus("در حال بررسی مجوزهای API و دریافت موجودی از Binance…");
 try{
  const result=await exchange.fetchBalance();
  if(!result||result.readOnlyVerified!==true)throw new Error("فقط‌خواندنی بودن کلید تأیید نشد.");
  renderBinanceBalances(result);
  updateBinanceConnectionUi(true,true);
  const updated=new Date(Number(result.updatedAt)||Date.now()).toLocaleString("fa-IR");
  setBinanceStatus(result.ipRestricted
   ?"موجودی با موفقیت دریافت شد · آخرین بررسی: "+updated
   :"موجودی دریافت شد؛ محدودیت IP برای این کلید فعال نیست · آخرین بررسی: "+updated,
   result.ipRestricted?"success":"warning");
 }catch(error){
  const balances=$("binanceBalances");
  if(balances){balances.replaceChildren();balances.hidden=true;}
  setBinanceStatus(String(error?.message||"دریافت موجودی ناموفق بود."),"error");
 }finally{
  if(button){button.disabled=false;button.textContent="به‌روزرسانی موجودی";}
 }
}
async function initializeBinanceAccount(){
 if(!IS_ANDROID_NATIVE_APP)return;
 const exchange=window.MarketPilotExchange;
 if(!exchange){setBinanceStatus("افزونه امن حساب در این نسخه بارگذاری نشد؛ برنامه را به‌روزرسانی کن.","error");return;}
 try{
  const status=await exchange.hasCredentials();
  const connected=Boolean(status?.connected);
  updateBinanceConnectionUi(connected);
  if(connected)await refreshBinanceAccount();
  else setBinanceStatus("برای مشاهده موجودی، یک کلید فقط‌خواندنی بساز و متصل کن.");
 }catch(error){setBinanceStatus(String(error?.message||"وضعیت حساب خوانده نشد."),"error");}
}
async function connectBinanceAccount(){
 const exchange=window.MarketPilotExchange;
 const apiKey=$("binanceApiKey").value.trim();
 const apiSecret=$("binanceApiSecret").value.trim();
 if(!exchange){setBinanceStatus("اتصال حساب فقط در نسخه APK اندروید در دسترس است.","error");return;}
 if(apiKey.length<16||apiSecret.length<16){$("binanceConnectDialogStatus").textContent="هر دو مقدار API Key و API Secret را کامل وارد کن.";return;}
 const button=$("saveBinanceCredentialsBtn");button.disabled=true;button.textContent="در حال ذخیره امن…";
 try{
  const saved=await exchange.saveCredentials({apiKey,apiSecret});
  if(!saved||saved.readOnlyVerified!==true)throw new Error("مجوز فقط‌خواندنی Binance پیش از ذخیره تأیید نشد.");
  $("binanceApiKey").value="";$("binanceApiSecret").value="";
  $("binanceConnectDialog").close();
  updateBinanceConnectionUi(true);
  setBinanceStatus("کلیدها روی دستگاه رمزگذاری شدند؛ اکنون مجوزها بررسی می‌شوند.");
  await refreshBinanceAccount();
 }catch(error){
  $("binanceApiKey").value="";$("binanceApiSecret").value="";
  $("binanceConnectDialogStatus").textContent=String(error?.message||"ذخیره امن کلید انجام نشد.");
  setBinanceStatus(String(error?.message||"ذخیره امن کلید انجام نشد."),"error");
 }finally{button.disabled=false;button.textContent="ذخیره امن و بررسی اتصال";}
}
async function disconnectBinanceAccount(){
 const exchange=window.MarketPilotExchange;
 if(!exchange)return;
 if(!confirm("کلید Binance و داده رمزگذاری‌شده آن از همین دستگاه حذف شود؟"))return;
 const button=$("disconnectBinanceBtn");button.disabled=true;
 try{
  await exchange.clearCredentials();
  updateBinanceConnectionUi(false);
  $("binanceBalances").replaceChildren();$("binanceBalances").hidden=true;
  setBinanceStatus("کلید Binance از این دستگاه حذف شد.","success");
 }catch(error){setBinanceStatus(String(error?.message||"حذف کلید ناموفق بود."),"error");}
 finally{button.disabled=false;}
}

let binanceTestnetOpenOrder=false;
function setBinanceTestnetStatus(message,tone="neutral"){
 const node=$("binanceTestnetStatus");
 if(!node)return;
 node.textContent=message;
 node.dataset.tone=tone;
}
function updateBinanceTestnetControls(connected){
 $("connectBinanceTestnetBtn").hidden=connected;
 $("refreshBinanceTestnetBtn").hidden=!connected;
 $("disconnectBinanceTestnetBtn").hidden=!connected;
 $("placeBinanceTestnetOrderBtn").disabled=!connected;
 $("queryBinanceTestnetOrderBtn").disabled=!connected;
 $("cancelBinanceTestnetOrderBtn").disabled=!connected||!binanceTestnetOpenOrder;
}
function renderBinanceTestnetBalances(result){
 const host=$("binanceTestnetBalances");
 if(!host)return;
 host.replaceChildren();
 const rows=Array.isArray(result?.balances)?result.balances:[];
 if(!rows.length){
  const empty=document.createElement("p");empty.className="helper";
  empty.textContent="در حساب آزمایشی موجودی غیرصفر نمایش داده نشد.";
  host.appendChild(empty);
 }else{
  rows.forEach(item=>{
   const row=document.createElement("div");row.className="exchange-balance-row";
   const asset=document.createElement("b");asset.className="exchange-balance-asset";asset.textContent=String(item.asset||"—");
   const total=document.createElement("strong");total.textContent=formatAssetAmount(item.total);
   const detail=document.createElement("small");detail.textContent="آزاد: "+formatAssetAmount(item.free)+" · قفل‌شده: "+formatAssetAmount(item.locked);
   const values=document.createElement("div");values.className="exchange-balance-values";values.append(total,detail);
   row.append(asset,values);host.appendChild(row);
  });
 }
 host.hidden=false;
}
function renderBinanceTestnetOrder(order){
 const statusNames={
  NEW:"باز و در انتظار اجرا",
  PARTIALLY_FILLED:"بخشی اجرا شده؛ باقی سفارش باز است",
  FILLED:"کامل اجرا شده",
  CANCELED:"لغو شده",
  PENDING_CANCEL:"در انتظار لغو",
  REJECTED:"رد شده",
  EXPIRED:"منقضی شده",
  EXPIRED_IN_MATCH:"منقضی در تطبیق"
 };
 const side=order.side==="BUY"?"خرید":"فروش";
 const time=Number(order.transactTime)>0?new Date(Number(order.transactTime)).toLocaleString("fa-IR"):"—";
 $("binanceTestnetOrderId").value=String(order.orderId||"");
 $("binanceTestnetSymbol").value=String(order.symbol||$("binanceTestnetSymbol").value);
 $("binanceTestnetLastOrder").textContent=
  side+" "+String(order.symbol||"")+" · وضعیت: "+(statusNames[order.status]||String(order.status||"نامشخص"))+
  " · مقدار اجراشده: "+formatAssetAmount(order.executedQty||"0")+
  " از "+formatAssetAmount(order.origQty||"0")+
  " · قیمت Limit: "+formatAssetAmount(order.price||"0")+
  " · شناسه: "+String(order.orderId||"—")+
  (time!=="—"?" · "+time:"");
 const open=order.status==="NEW"||order.status==="PARTIALLY_FILLED";
 binanceTestnetOpenOrder=open;
 $("cancelBinanceTestnetOrderBtn").disabled=!open;
 $("queryBinanceTestnetOrderBtn").disabled=false;
 return open;
}
async function refreshBinanceTestnetAccount(){
 const exchange=window.MarketPilotTestnet;
 if(!IS_ANDROID_NATIVE_APP||!exchange){setBinanceTestnetStatus("اتصال Spot Testnet فقط در APK اندروید در دسترس است.","warning");return;}
 const button=$("refreshBinanceTestnetBtn");
 if(button){button.disabled=true;button.textContent="در حال دریافت…";}
 setBinanceTestnetStatus("در حال دریافت موجودی مجازی از سرور Spot Testnet…");
 try{
  const result=await exchange.fetchAccount();
  if(!result||result.environment!=="SPOT_TESTNET"||result.canTrade!==true)throw new Error("محیط آزمایشی یا مجوز معامله تأیید نشد.");
  renderBinanceTestnetBalances(result);
  updateBinanceTestnetControls(true);
  const updated=new Date(Number(result.updatedAt)||Date.now()).toLocaleString("fa-IR");
  setBinanceTestnetStatus("حساب آزمایشی متصل است؛ موجودی مجازی دریافت شد · "+updated,"success");
 }catch(error){
  $("binanceTestnetBalances").replaceChildren();$("binanceTestnetBalances").hidden=true;
  updateBinanceTestnetControls(true);
  setBinanceTestnetStatus(String(error?.message||"دریافت حساب آزمایشی ناموفق بود."),"error");
 }finally{if(button){button.disabled=false;button.textContent="به‌روزرسانی موجودی آزمایشی";}}
}
async function initializeBinanceTestnet(){
 if(!IS_ANDROID_NATIVE_APP)return;
 const exchange=window.MarketPilotTestnet;
 if(!exchange){setBinanceTestnetStatus("افزونه امن Testnet بارگذاری نشده است؛ برنامه را به‌روزرسانی کن.","error");return;}
 try{
  const status=await exchange.hasCredentials();
  const connected=Boolean(status?.connected);
  updateBinanceTestnetControls(connected);
  if(connected)await refreshBinanceTestnetAccount();
  else setBinanceTestnetStatus("هنوز کلید Spot Testnet متصل نشده است. کلید را فقط از پرتال رسمی Testnet بساز.");
 }catch(error){updateBinanceTestnetControls(false);setBinanceTestnetStatus(String(error?.message||"وضعیت اتصال Testnet خوانده نشد."),"error");}
}
async function connectBinanceTestnet(){
 const exchange=window.MarketPilotTestnet;
 const apiKey=$("binanceTestnetApiKey").value.trim();
 const apiSecret=$("binanceTestnetApiSecret").value.trim();
 if(!exchange){setBinanceTestnetStatus("افزونه Testnet فقط در نسخه APK اندروید فعال است.","error");return;}
 if(apiKey.length<16||apiSecret.length<16){
  $("binanceTestnetConnectDialogStatus").textContent="Testnet API Key و API Secret را کامل وارد کن.";return;
 }
 const button=$("saveBinanceTestnetCredentialsBtn");
 button.disabled=true;button.textContent="در حال بررسی مستقیم Testnet…";
 $("binanceTestnetConnectDialogStatus").textContent="کلید فقط با میزبان Spot Testnet بررسی می‌شود.";
 try{
  const saved=await exchange.saveCredentials({apiKey,apiSecret});
  if(!saved||saved.environment!=="SPOT_TESTNET"||saved.canTrade!==true)throw new Error("اتصال یا مجوز معامله Spot Testnet تأیید نشد.");
  $("binanceTestnetConnectDialog").close();
  updateBinanceTestnetControls(true);
  setBinanceTestnetStatus("کلید جداگانه Testnet با Android Keystore رمزگذاری شد؛ موجودی در حال دریافت است.","success");
  await refreshBinanceTestnetAccount();
 }catch(error){
  $("binanceTestnetConnectDialogStatus").textContent=String(error?.message||"ذخیره امن کلید Testnet ناموفق بود.");
  setBinanceTestnetStatus(String(error?.message||"اتصال Testnet ناموفق بود."),"error");
 }finally{
  $("binanceTestnetApiKey").value="";$("binanceTestnetApiSecret").value="";
  button.disabled=false;button.textContent="بررسی و ذخیره امن Testnet";
 }
}
async function disconnectBinanceTestnet(){
 const exchange=window.MarketPilotTestnet;
 if(!exchange)return;
 if(!confirm("کلیدهای Spot Testnet رمزگذاری‌شده از همین دستگاه حذف شوند؟ سفارش‌های قبلی در حساب Testnet باقی می‌مانند."))return;
 const button=$("disconnectBinanceTestnetBtn");button.disabled=true;
 try{
  await exchange.clearCredentials();
  $("binanceTestnetBalances").replaceChildren();$("binanceTestnetBalances").hidden=true;
  $("binanceTestnetOrderId").value="";
  binanceTestnetOpenOrder=false;
  $("binanceTestnetLastOrder").textContent="اتصال آزمایشی حذف شد. سفارش‌های Testnet در سرور صرافی باقی می‌مانند.";
  updateBinanceTestnetControls(false);
  setBinanceTestnetStatus("کلید Testnet از این دستگاه حذف شد؛ سفارش‌های قبلی در حساب آزمایشی صرافی باقی می‌مانند.","success");
 }catch(error){setBinanceTestnetStatus(String(error?.message||"حذف کلید Testnet ناموفق بود."),"error");}
 finally{button.disabled=false;}
}
async function placeBinanceTestnetOrder(){
 const exchange=window.MarketPilotTestnet;
 if(!exchange){setBinanceTestnetStatus("افزونه Testnet در دسترس نیست.","error");return;}
 const symbol=$("binanceTestnetSymbol").value.trim().toUpperCase();
 const side=$("binanceTestnetSide").value;
 const quantity=$("binanceTestnetQuantity").value.trim();
 const price=$("binanceTestnetPrice").value.trim();
 if(!/^[A-Z0-9]{5,20}$/.test(symbol)||!(side==="BUY"||side==="SELL")||
    !/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(quantity)||
    !/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(price)||
    !(Number(quantity)>0)||!(Number(price)>0)){
  $("binanceTestnetOrderStatus").textContent="نماد، مقدار و قیمت Limit معتبر وارد کن.";return;
 }
 const sideText=side==="BUY"?"خرید":"فروش";
 if(!confirm("تأیید ثبت سفارش مجازی در Binance Spot Testnet؟\n\n"+sideText+" "+symbol+"\nمقدار: "+quantity+"\nقیمت Limit: "+price+" USDT\n\nاین سفارش فقط در محیط آزمایشی ثبت می‌شود."))return;
 const button=$("placeBinanceTestnetOrderBtn");
 button.disabled=true;button.textContent="در حال اعتبارسنجی و ثبت در Testnet…";
 $("binanceTestnetOrderStatus").textContent="در حال بررسی فیلترهای صرافی، موجودی و سپس اعتبارسنجی سفارش…";
 try{
  const order=await exchange.placeLimitOrder({symbol,side,quantity,price});
  if(!order||order.environment!=="SPOT_TESTNET"||!order.orderId)throw new Error("پاسخ معتبر سفارش آزمایشی دریافت نشد.");
  const open=renderBinanceTestnetOrder(order);
  $("binanceTestnetOrderStatus").textContent="سفارش به سرور Spot Testnet ارسال شد؛ وضعیت فعلی: "+String(order.status||"نامشخص")+".";
  setBinanceTestnetStatus("سفارش فقط در حساب مجازی Spot Testnet ثبت شد.","success");
  if(open)queryBinanceTestnetOrder(true);
  refreshBinanceTestnetAccount();
 }catch(error){
  $("binanceTestnetOrderStatus").textContent=String(error?.message||"ثبت سفارش در Testnet ناموفق بود.");
 }finally{button.disabled=false;button.textContent="ثبت سفارش در Spot Testnet";}
}
async function queryBinanceTestnetOrder(silent=false){
 const exchange=window.MarketPilotTestnet;
 const symbol=$("binanceTestnetSymbol").value.trim().toUpperCase();
 const orderId=$("binanceTestnetOrderId").value.trim();
 if(!exchange||!(/^[A-Z0-9]{5,20}$/.test(symbol))||!(/^[0-9]{1,20}$/.test(orderId))||!(Number(orderId)>0)){
  if(!silent)$("binanceTestnetOrderStatus").textContent="نماد و شناسه سفارش معتبر وارد کن.";
  return null;
 }
 const button=$("queryBinanceTestnetOrderBtn");if(button){button.disabled=true;button.textContent="در حال بررسی…";}
 try{
  const order=await exchange.queryOrder({symbol,orderId});
  if(!order||order.environment!=="SPOT_TESTNET")throw new Error("پاسخ سفارش متعلق به Testnet تأیید نشد.");
  renderBinanceTestnetOrder(order);
  $("binanceTestnetOrderStatus").textContent="وضعیت سفارش از Binance Spot Testnet به‌روزرسانی شد.";
  return order;
 }catch(error){
  if(!silent)$("binanceTestnetOrderStatus").textContent=String(error?.message||"پیگیری سفارش ناموفق بود.");
  return null;
 }finally{if(button){button.disabled=false;button.textContent="بررسی وضعیت";}}
}
async function cancelBinanceTestnetOrder(){
 const exchange=window.MarketPilotTestnet;
 const symbol=$("binanceTestnetSymbol").value.trim().toUpperCase();
 const orderId=$("binanceTestnetOrderId").value.trim();
 if(!exchange||!(/^[A-Z0-9]{5,20}$/.test(symbol))||!(/^[0-9]{1,20}$/.test(orderId))||!(Number(orderId)>0)){
  $("binanceTestnetOrderStatus").textContent="نماد و شناسه سفارش معتبر وارد کن.";return;
 }
 if(!confirm("این سفارش باز در Binance Spot Testnet لغو شود؟"))return;
 const button=$("cancelBinanceTestnetOrderBtn");button.disabled=true;button.textContent="در حال لغو…";
 let remainsOpen=true;
 try{
  const order=await exchange.cancelOrder({symbol,orderId});
  if(!order||order.environment!=="SPOT_TESTNET")throw new Error("پاسخ لغو متعلق به Testnet تأیید نشد.");
  remainsOpen=renderBinanceTestnetOrder(order);
  $("binanceTestnetOrderStatus").textContent="درخواست لغو در Spot Testnet انجام شد؛ وضعیت فعلی: "+String(order.status||"نامشخص")+".";
  refreshBinanceTestnetAccount();
 }catch(error){$("binanceTestnetOrderStatus").textContent=String(error?.message||"لغو سفارش ناموفق بود.");}
 finally{button.disabled=!remainsOpen;button.textContent="لغو سفارش باز";}
}
function renderBackupStatus(){
 const host=$("backupStatus");
 if(!host)return;
 let stamp="";
 try{stamp=localStorage.getItem(BACKUP_STAMP_KEY)||"";}catch(_){}
 if(!stamp){host.textContent="هنوز درخواستی برای ساخت فایل پشتیبان ثبت نشده است.";return;}
 const date=new Date(stamp);
 host.textContent=Number.isFinite(date.getTime())
  ?"آخرین درخواست ساخت پشتیبان: "+date.toLocaleString("fa-IR")+" · ذخیره‌شدن فایل را در پوشه دانلود بررسی کن."
  :"وضعیت آخرین درخواست پشتیبان مشخص نیست.";
}
async function exportBackup(){
 if(!window.MarketSecurity){notify("ماژول امنیت پشتیبان بارگذاری نشد.");return;}
 const password=prompt("برای رمزگذاری فایل پشتیبان، یک عبارت عبور طولانی وارد کن. این عبارت را در جای امن نگه دار؛ بازیابی بدون آن ممکن نیست.");
 if(password===null)return;
 if(password.length<12){notify("عبارت عبور باید حداقل ۱۲ نویسه داشته باشد.");return;}
 const confirmation=prompt("عبارت عبور را دوباره وارد کن:");
 if(confirmation===null)return;
 if(password!==confirmation){notify("عبارت‌های عبور یکسان نیستند.");return;}
 try{
  const encrypted=await MarketSecurity.encrypt({app:"MarketPilot Lab",backup_version:1,exported_at:new Date().toISOString(),data:book},password);
  const blob=new Blob([JSON.stringify(encrypted,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download="marketpilot-encrypted-backup-"+new Date().toISOString().slice(0,10)+".json";
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  try{localStorage.setItem(BACKUP_STAMP_KEY,new Date().toISOString());}catch(_){}
  renderBackupStatus();
  notify("درخواست ساخت فایل پشتیبان انجام شد؛ ذخیره‌شدن آن را در پوشه دانلود بررسی کن.");
 }catch(error){console.error(error);notify("ساخت پشتیبان رمزگذاری‌شده ناموفق بود.");}
}
function validateBackup(data){if(!data||data.app!=="MarketPilot Lab"||data.backup_version!==1||!data.data||data.data.version!==2)throw new Error("ساختار فایل پشتیبان معتبر نیست.");const d=data.data;if(!Number.isFinite(d.cash)||d.cash<0||!d.positions||!Array.isArray(d.history)||!Array.isArray(d.closedTrades))throw new Error("اطلاعات مالی داخل فایل معتبر نیست.");for(const [symbol,p] of Object.entries(d.positions)){if(!symbol||!p||!Number.isFinite(p.amount)||p.amount<=0||!Number.isFinite(p.avgPrice)||p.avgPrice<=0)throw new Error("اطلاعات یکی از موقعیت‌های باز نامعتبر است.");}if(!d.profile||typeof d.profile.name!=="string")throw new Error("پروفایل فایل معتبر نیست.");return d;}
async function importBackup(file){
 try{
  const envelope=JSON.parse(await file.text());
  let data;
  if(envelope&&envelope.format==="marketpilot-encrypted-backup"){
   const password=prompt("عبارت عبور فایل پشتیبان را وارد کن:");
   if(password===null)return;
   data=await window.MarketSecurity.decrypt(envelope,password);
  }else if(envelope&&envelope.app==="MarketPilot Lab"&&envelope.backup_version===1){
   if(!confirm("این فایل پشتیبان قدیمی و رمزگذاری‌نشده است. فقط اگر به فایل و محل نگهداری آن اعتماد داری ادامه بده."))return;
   data=envelope;
  }else throw new Error("ساختار فایل پشتیبان معتبر نیست.");
  const restored=validateBackup(data);
  restored.pilotSettings=normalizePilotSettings(restored.pilotSettings);
  if(!Array.isArray(restored.pilotLog))restored.pilotLog=[];
  if(!Number.isFinite(restored.pilotPeakEquity)||restored.pilotPeakEquity<=0)restored.pilotPeakEquity=restored.startingCash||INITIAL;
  if(!confirm("با بازیابی این فایل، اطلاعات تمرینی فعلی جایگزین می‌شوند. ادامه می‌دهید؟"))return;
  book=restored;save();renderProfile();renderPortfolio();notify("پشتیبان با موفقیت بازیابی شد.");
 }catch(e){notify(e.message==="رمز اشتباه است یا فایل آسیب دیده است."?e.message:(e.message||"خواندن فایل پشتیبان ناموفق بود."));}
 finally{$("backupFile").value="";}
}

const CLOUD_BACKUP_TABLE="marketpilot_cloud_backups";
function setCloudBackupStatus(message,tone="neutral"){
 const node=$("cloudBackupStatus");
 if(node){node.textContent=message;node.dataset.tone=tone;}
}
function updateCloudBackupUi(){
 const authState=window.MarketPilotAuthState||{};
 const client=window.MarketPilotAuth?.getClient?.();
 const ready=Boolean(client&&authState.authenticated&&!authState.guest);
 ["cloudBackupSaveBtn","cloudBackupRestoreBtn"].forEach(id=>{const button=$(id);if(button)button.disabled=!ready;});
 if(ready)setCloudBackupStatus("حساب آنلاین آماده است. نسخه پشتیبان فقط با انتخاب خودت ذخیره یا بازیابی می‌شود.");
 else if(authState.guest)setCloudBackupStatus("این قابلیت برای حساب مهمان فعال نیست؛ برای پشتیبان ابری با حساب آنلاین وارد شو.","warning");
 else setCloudBackupStatus("برای استفاده، ابتدا ورود آنلاین Supabase را راه‌اندازی کن.","warning");
}
async function requireCloudBackupContext(){
 const client=window.MarketPilotAuth?.getClient?.();
 const authState=window.MarketPilotAuthState||{};
 if(!client||!authState.authenticated||authState.guest)throw new Error("برای پشتیبان ابری باید با حساب آنلاین وارد شده باشی.");
 const {data,error}=await client.auth.getUser();
 if(error||!data?.user?.id)throw new Error("نشست حساب معتبر نیست؛ دوباره وارد شو.");
 return {client,user:data.user};
}
function cloudBackupError(error){
 const message=String(error?.message||"");
 if(/PGRST205|42P01|does not exist|schema cache/i.test(message))return "جدول پشتیبان ابری هنوز ساخته نشده است؛ راهنمای نصب migration را در docs/CLOUD_BACKUP.md ببین.";
 if(/42501|row.level security|permission denied/i.test(message))return "دسترسی امن رد شد؛ نصب migration و سیاست‌های RLS را بررسی کن.";
 return "ارتباط با فضای ابری ناموفق بود. اتصال و تنظیمات Supabase را بررسی کن.";
}
function setCloudBackupBusy(busy){
 const authState=window.MarketPilotAuthState||{};
 const available=Boolean(authState.authenticated&&!authState.guest&&window.MarketPilotAuth?.getClient?.());
 ["cloudBackupSaveBtn","cloudBackupRestoreBtn"].forEach(id=>{const button=$(id);if(button)button.disabled=Boolean(busy)||!available;});
}
async function saveCloudBackup(){
 try{
  const {client,user}=await requireCloudBackupContext();
  if(!window.MarketSecurity)throw new Error("ماژول رمزنگاری بارگذاری نشد؛ برنامه را تازه کن.");
  const password=prompt("برای رمزگذاری نسخه پشتیبان ابری، عبارت عبور طولانی و منحصربه‌فردی با حداقل ۱۲ نویسه وارد کن. این عبارت در سرور ذخیره نمی‌شود.");
  if(password===null)return;
  if(password.length<12)throw new Error("عبارت عبور باید حداقل ۱۲ نویسه داشته باشد.");
  const confirmation=prompt("عبارت عبور را دوباره وارد کن:");
  if(confirmation===null)return;
  if(password!==confirmation)throw new Error("عبارت‌های عبور یکسان نیستند.");
  setCloudBackupBusy(true);
  setCloudBackupStatus("در حال بررسی نسخه پشتیبان قبلی…");
  const {data:previous,error:readError}=await client.from(CLOUD_BACKUP_TABLE).select("updated_at").eq("user_id",user.id).maybeSingle();
  if(readError)throw readError;
  if(previous&&!confirm("نسخه پشتیبان قبلی این حساب با نسخه جدید جایگزین می‌شود. ادامه می‌دهی؟"))return;
  setCloudBackupStatus("در حال رمزگذاری و ذخیره نسخه پشتیبان…");
  const envelope=await MarketSecurity.encrypt({app:"MarketPilot Lab",backup_version:1,exported_at:new Date().toISOString(),data:book},password);
  const {error}=await client.from(CLOUD_BACKUP_TABLE).upsert({
   user_id:user.id,
   payload:envelope,
   updated_at:new Date().toISOString()
  },{onConflict:"user_id"});
  if(error)throw error;
  const stamp=new Date().toLocaleString("fa-IR");
  setCloudBackupStatus("نسخه پشتیبان رمزگذاری‌شده ذخیره شد · "+stamp,"success");
  notify("پشتیبان رمزگذاری‌شده در حساب ابری ذخیره شد.");
 }catch(error){
  const message=/عبارت عبور|عبارت‌های عبور|ماژول رمزنگاری|حساب آنلاین/.test(String(error?.message||""))?error.message:cloudBackupError(error);
  setCloudBackupStatus(message,"error");
  notify(message);
 }finally{setCloudBackupBusy(false);}
}
async function restoreCloudBackup(){
 try{
  const {client,user}=await requireCloudBackupContext();
  if(!window.MarketSecurity)throw new Error("ماژول رمزنگاری بارگذاری نشد؛ برنامه را تازه کن.");
  setCloudBackupBusy(true);
  setCloudBackupStatus("در حال دریافت نسخه پشتیبان رمزگذاری‌شده…");
  const {data,error}=await client.from(CLOUD_BACKUP_TABLE).select("payload,updated_at").eq("user_id",user.id).maybeSingle();
  if(error)throw error;
  if(!data||!data.payload){setCloudBackupStatus("برای این حساب هنوز نسخه پشتیبان ابری ثبت نشده است.","warning");return;}
  const password=prompt("عبارت عبوری را که هنگام ساخت نسخه پشتیبان انتخاب کردی وارد کن:");
  if(password===null)return;
  const envelope=await MarketSecurity.decrypt(data.payload,password);
  const restored=validateBackup(envelope);
  if(!confirm("با بازیابی نسخه ابری، دفتر تمرینی فعلی این دستگاه جایگزین می‌شود. قبل از ادامه از اطلاعات فعلی پشتیبان بگیر. ادامه می‌دهی؟"))return;
  restored.pilotSettings=normalizePilotSettings(restored.pilotSettings);
  if(!Array.isArray(restored.pilotLog))restored.pilotLog=[];
  if(!Number.isFinite(restored.pilotPeakEquity)||restored.pilotPeakEquity<=0)restored.pilotPeakEquity=restored.startingCash||INITIAL;
  book=restored;save();renderProfile();renderPortfolio();renderPilot();
  const stamp=data.updated_at?new Date(data.updated_at).toLocaleString("fa-IR"):"زمان نامشخص";
  setCloudBackupStatus("نسخه ابری بازیابی شد · آخرین ذخیره: "+stamp,"success");
  notify("نسخه پشتیبان ابری بازیابی شد.");
 }catch(error){
  const message=error?.message==="رمز اشتباه است یا فایل آسیب دیده است."?error.message:/ماژول رمزنگاری|حساب آنلاین/.test(String(error?.message||""))?error.message:cloudBackupError(error);
  setCloudBackupStatus(message,"error");
  notify(message);
 }finally{setCloudBackupBusy(false);}
}

function configureCapital(){if(!isPaperMode()){notify("تنظیم سرمایه فقط در حالت آزمایشی فعال است.");return;} $("capitalAmount").value=String(book.startingCash||INITIAL);$("capitalDialog").showModal();}
function confirmCapital(){if(!isPaperMode()){notify("تنظیم سرمایه فقط در حالت آزمایشی فعال است.");return;}const amount=Number($("capitalAmount").value);if(!Number.isFinite(amount)||amount<100||amount>100000000){notify("موجودی اولیه باید بین ۱۰۰ تا ۱۰۰٬۰۰۰٬۰۰۰ تتر باشد.");return;}if(!confirm("با تغییر سرمایه اولیه، همه معاملات و موقعیت‌های تمرینی فعلی پاک می‌شوند. ادامه می‌دهید؟"))return;const profile=book.profile;book=fresh();book.cash=amount;book.startingCash=amount;book.profile=profile;save();renderPortfolio();$("capitalDialog").close();notify("سرمایه تمرین تنظیم شد.");}
function editProfile(){$("profileName").value=book.profile.name||"";$("profileEmail").value=book.profile.email||"";$("profileDialog").showModal();}
$("liveModeBtn").addEventListener("click",()=>applyMode("live"));$("paperModeBtn").addEventListener("click",()=>applyMode("paper"));
$("connectionGuideBtn").addEventListener("click",()=> $("connectionGuideDialog").showModal());
$("connectBinanceBtn").addEventListener("click",()=> $("binanceConnectDialog").showModal());
$("refreshBinanceBtn").addEventListener("click",refreshBinanceAccount);
$("disconnectBinanceBtn").addEventListener("click",disconnectBinanceAccount);
$("saveBinanceCredentialsBtn").addEventListener("click",connectBinanceAccount);
window.addEventListener("marketpilot-exchange-ready",initializeBinanceAccount);
$("connectBinanceTestnetBtn").addEventListener("click",()=> $("binanceTestnetConnectDialog").showModal());
$("refreshBinanceTestnetBtn").addEventListener("click",refreshBinanceTestnetAccount);
$("disconnectBinanceTestnetBtn").addEventListener("click",disconnectBinanceTestnet);
$("saveBinanceTestnetCredentialsBtn").addEventListener("click",connectBinanceTestnet);
$("placeBinanceTestnetOrderBtn").addEventListener("click",placeBinanceTestnetOrder);
$("queryBinanceTestnetOrderBtn").addEventListener("click",()=>queryBinanceTestnetOrder(false));
$("cancelBinanceTestnetOrderBtn").addEventListener("click",cancelBinanceTestnetOrder);
window.addEventListener("marketpilot-exchange-ready",initializeBinanceTestnet);
$("binanceTestnetConnectDialog").addEventListener("close",()=>{
 $("binanceTestnetApiKey").value="";
 $("binanceTestnetApiSecret").value="";
 $("binanceTestnetConnectDialogStatus").textContent="";
});
$("binanceConnectDialog").addEventListener("close",()=>{
 $("binanceApiKey").value="";
 $("binanceApiSecret").value="";
 $("binanceConnectDialogStatus").textContent="";
});


$("pilotSaveSettings").addEventListener("click",savePilotSettings);$("pilotApplyCapital").addEventListener("click",applyPilotCapital);$("pilotStart").addEventListener("click",startPaperPilot);
$("heroStart").addEventListener("click",()=>{navigateTab("assistant");startPaperPilot();});
$("pilotFxRate").addEventListener("input",()=>{const rate=Number($("pilotFxRate").value)||0,amount=Number($("pilotCapital").value)||0;$("pilotTomanPreview").textContent=rate>0?"معادل سرمایهٔ شروع: "+Math.round(amount*rate).toLocaleString("fa-IR")+" تومان":"برای دیدن معادل تومان، نرخ تبدیل را وارد کن.";});$("pilotRunOnce").addEventListener("click",runPilotOnce);$("pilotStop").addEventListener("click",stopPaperPilot);$("exportBackupBtn").addEventListener("click",exportBackup);$("importBackupBtn").addEventListener("click",()=>$("backupFile").click());$("backupFile").addEventListener("change",e=>{const file=e.target.files?.[0];if(file)importBackup(file);});$("cloudBackupSaveBtn")?.addEventListener("click",saveCloudBackup);$("cloudBackupRestoreBtn")?.addEventListener("click",restoreCloudBackup);$("backtestBtn").addEventListener("click",runBacktest);$("confirmTrade").addEventListener("click",executeTrade);$("tradePrice").addEventListener("input",estimate);$("tradeAmount").addEventListener("input",estimate);$("scanBtn").addEventListener("click",scan);$("timeframe").addEventListener("change",scan);$("symbolFilter").addEventListener("input",renderMarket);$("accountBtn").addEventListener("click",editProfile);$("editProfileBtn").addEventListener("click",editProfile);
const PAGE_GUIDES={
 home:["داشبورد","در این صفحه خلاصه وضعیت بازار، تغییرات مهم و نمودار بیت‌کوین را می‌بینی. برای جزئیات بیشتر از منوی «بازار و تحلیل» استفاده کن."],
 markets:["بازار و تحلیل","رمزارز را جست‌وجو کن، بازه زمانی را تغییر بده و تحلیل شاخص‌ها را ببین. ابزار بک‌تست در بخش ابزارهای پیشرفته قرار دارد."],
 portfolio:["پرتفوی","این بخش فقط برای حساب تمرینی است. موجودی، موقعیت‌های باز، سود و زیان و تاریخچه معاملات مجازی را نمایش می‌دهد."],
 assistant:["مدیریت خودکار","ابتدا سرمایه مجازی و حدود ریسک را تنظیم کن. سپس می‌توانی یک چرخه تحلیل یا بررسی خودکار را اجرا کنی؛ این موتور فقط معاملات آزمایشی می‌سازد."],
 connections:["اتصال سرویس‌ها","سرویس را انتخاب کن تا سایت رسمی آن باز شود. شرایط و مجوزها را همان‌جا بررسی کن. فقط اتصال‌هایی که API یا OAuth آن‌ها با موفقیت تأیید شده باشد، متصل نمایش داده می‌شوند."],
 settings:["تنظیمات","پروفایل، پشتیبان‌گیری، امنیت و نسخه برنامه را از این قسمت مدیریت کن."]
};
$("pageHelpBtn")?.addEventListener("click",()=>{
 const page=document.querySelector(".view.active")?.dataset.page||"home",guide=PAGE_GUIDES[page]||PAGE_GUIDES.home;
 $("pageHelpTitle").textContent=guide[0];$("pageHelpText").textContent=guide[1];$("pageHelpDialog").showModal();
});
$("saveProfile").addEventListener("click",()=>{const name=$("profileName").value.trim();if(!name){notify("نام نمایشی را وارد کنید.");return;}book.profile={name,email:$("profileEmail").value.trim()};save();renderProfile();$("profileDialog").close();notify("پروفایل محلی ذخیره شد.");});
$("depositBtn").addEventListener("click",()=>openCash("deposit"));$("withdrawBtn").addEventListener("click",()=>openCash("withdraw"));$("confirmCash").addEventListener("click",executeCash);
$("capitalBtn").addEventListener("click",configureCapital);$("confirmCapital").addEventListener("click",confirmCapital);$("resetBtn").addEventListener("click",()=>{if(!isPaperMode()){notify("بازنشانی حساب فقط در حالت آزمایشی فعال است.");return;}if(!confirm("موجودی و تمام معاملات تمرینی پاک و حساب به ۱۰٬۰۰۰ تتر بازگردانی شود؟"))return;const profile=book.profile;book=fresh();book.profile=profile;save();renderPortfolio();renderPilot();notify("تمرین از ابتدا آغاز شد.");});
function applyMode(mode,persist=true){
  appMode=window.MarketMode?window.MarketMode.normalize(mode):"live";
  if(persist&&window.MarketMode)window.MarketMode.save(getModeStorage(),MODE_KEY,appMode);
  const paper=isPaperMode();
  document.body.dataset.mode=appMode;
  $("liveModeBtn").setAttribute("aria-pressed",String(!paper));
  $("paperModeBtn").setAttribute("aria-pressed",String(paper));
  document.querySelectorAll("[data-paper-only]").forEach(element=>{element.hidden=!paper;});
  document.querySelectorAll("[data-live-only]").forEach(element=>{element.hidden=paper;});
  if(!paper){if(state.paperPilotRunning)state.paperPilotRunning=false;if(document.querySelector('.view[data-page="portfolio"]')?.classList.contains("active"))navigateTab("home");}
  renderMarket();renderPilot();
}
function navigateTab(name){
 if(name==="portfolio"&&!isPaperMode()){notify("پرتفوی فقط در حالت آزمایشی در دسترس است.");name="home";}
 document.querySelectorAll(".view").forEach(view=>view.classList.toggle("active",view.dataset.page===name));
 document.querySelectorAll(".nav-item").forEach(button=>button.classList.toggle("active",button.dataset.tab===name));
 if(name==="portfolio")renderPortfolio();
 if(name==="markets")renderMarket();
 if(name==="assistant")renderPilot();
 window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll(".nav-item,[data-tab]").forEach(button=>button.addEventListener("click",()=>navigateTab(button.dataset.tab)));
document.querySelectorAll('[data-action="scan"]').forEach(button=>button.addEventListener("click",()=>scan()));

if(state.refreshTimer)clearInterval(state.refreshTimer);
state.refreshTimer=setInterval(()=>{if(!document.hidden&&(!$("applicationShell")||!$("applicationShell").hidden))scan(true);},300000);
document.addEventListener("visibilitychange",()=>{
 if(document.hidden){stopMarketStream();state.marketStreamStatus="paused";return;}
 startMarketStream();
 if((!$("applicationShell")||!$("applicationShell").hidden)&&state.lastScanAt&&Date.now()-state.lastScanAt>300000)scan(true);
});
window.addEventListener("online",startMarketStream);
window.addEventListener("offline",()=>{stopMarketStream();state.marketStreamStatus="offline";$("scanStatus").textContent="اتصال اینترنت قطع است · قیمت‌ها به‌روز نمی‌شوند";});
window.addEventListener("marketpilot-user",event=>{
 const identity=event.detail||{};
 if(identity.name)book.profile.name=String(identity.name).slice(0,32);
 if(identity.email)book.profile.email=String(identity.email).slice(0,100);
 save();renderProfile();updateCloudBackupUi();
});
window.addEventListener("marketpilot-auth-ready",()=>{
 updateCloudBackupUi();
 startMarketStream();
 if(!state.lastScanAt)scan(true);
});
window.addEventListener("marketpilot-onboarding-complete",event=>{
 const mode=event.detail&&event.detail.mode==="paper"?"paper":"live";
 applyMode(mode);
 if(mode==="paper")navigateTab("assistant");
});
if("serviceWorker"in navigator&&location.protocol!=="file:")addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
applyMode(appMode,false);
renderProfile();renderPortfolio();renderPilot();renderBackupStatus();updateCloudBackupUi();
if(IS_ANDROID_NATIVE_APP&&window.MarketPilotExchange)initializeBinanceAccount();
if(IS_ANDROID_NATIVE_APP&&window.MarketPilotTestnet)initializeBinanceTestnet();

const cachedMarket=window.MarketCache?.load();
if(cachedMarket){
  state.rows=cachedMarket.rows;
  state.dataTimeframe=cachedMarket.timeframe;
  if(["1h","4h","1d"].includes(cachedMarket.timeframe))$("timeframe").value=cachedMarket.timeframe;
  renderMarket();renderHomeOpportunities();renderPortfolio();renderPilot();startMarketStream();
  const btc=state.rows.find(x=>x.symbol==="BTC/USDT");
  if(btc){
    $("btcPrice").textContent=Number.isFinite(Number(btc.price))?"$"+priceText(btc.price):"—";
    $("btcChange").textContent=changeText(btc.change_24h);
    $("btcSignal").textContent="داده ذخیره‌شده";
  }
  $("scanStatus").textContent="آخرین داده ذخیره‌شده · در انتظار اتصال";
  $("lastScanAt").textContent="آخرین داده معتبر: "+new Date(cachedMarket.savedAt).toLocaleString("fa-IR")+" · فقط مشاهده";
}
if(!$("applicationShell")||!$("applicationShell").hidden)scan();
