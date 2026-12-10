"use strict";
const $=id=>document.getElementById(id);
const KEY="marketpilot.local.v2", INITIAL=10000, PAPER_FEE_RATE=0.001;
const state={rows:[],trade:null,cashAction:null,chart:null,timer:null,refreshTimer:null,lastScanAt:0};
const money=n=>Number(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fa=n=>Number(n||0).toLocaleString("fa-IR",{maximumFractionDigits:2});
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function fresh(){return {version:2,profile:{name:"معامله‌گر",email:""},cash:INITIAL,startingCash:INITIAL,externalFlows:0,positions:{},history:[],closedTrades:[]};}
function load(){try{const v=JSON.parse(localStorage.getItem(KEY));if(v?.version===2&&Number.isFinite(v.cash)&&v.positions&&Array.isArray(v.history)){if(!Number.isFinite(v.externalFlows))v.externalFlows=0;return v;}}catch(e){console.warn("Local profile read failed",e);}return fresh();}
let book=load();
function save(){try{localStorage.setItem(KEY,JSON.stringify(book));}catch(e){notify("فضای ذخیره‌سازی مرورگر کافی نیست.");}}
function notify(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(state.timer);state.timer=setTimeout(()=>$("toast").classList.remove("show"),2600);}
const NATIVE_DEFAULT_SYMBOLS=["BTC/USDT","ETH/USDT","BNB/USDT","SOL/USDT","XRP/USDT","ADA/USDT","DOGE/USDT","AVAX/USDT","LINK/USDT","DOT/USDT"];
const IS_NATIVE_APP=Boolean(window.Capacitor?.isNativePlatform?.())||(location.protocol==="https:"&&location.hostname==="localhost");
async function publicMarketRequest(path,params){const query=new URLSearchParams(params);let lastError;for(const base of ["https://data-api.binance.vision/api/v3/","https://api.binance.com/api/v3/"]){try{const response=await fetch(base+path+"?"+query.toString());let body;try{body=await response.json();}catch{throw new Error("پاسخ سرویس عمومی بازار قابل خواندن نیست.");}if(!response.ok)throw new Error(body.msg||"داده عمومی Binance در دسترس نیست.");return body;}catch(error){lastError=error;}}throw new Error(lastError?.message||"اتصال به سرویس عمومی بازار برقرار نشد.");}
async function fetchNativeCandles(symbol,timeframe,limit){const pair=symbol.replace("/","").toUpperCase(),rows=await publicMarketRequest("klines",{symbol:pair,interval:timeframe,limit:String(limit)});if(!Array.isArray(rows))throw new Error("داده کندل نامعتبر است.");return rows.map(c=>[Number(c[0]),Number(c[1]),Number(c[2]),Number(c[3]),Number(c[4]),Number(c[5])]);}
function emaValues(values,span){const alpha=2/(span+1),out=[];let current=values[0];out.push(current);for(let i=1;i<values.length;i++){current=alpha*values[i]+(1-alpha)*current;out.push(current);}return out;}
function analyzeNativeCandles(candles){if(candles.length<35)return {signal:"HOLD",score:0,reason:"Not enough candle history"};const close=candles.map(c=>c[4]),fast=emaValues(close,12),slow=emaValues(close,26),macd=fast.map((v,i)=>v-slow[i]),signalLine=emaValues(macd,9),hist=macd.map((v,i)=>v-signalLine[i]);let avgGain=0,avgLoss=0;for(let i=1;i<close.length;i++){const delta=close[i]-close[i-1],gain=Math.max(delta,0),loss=Math.max(-delta,0);if(i===1){avgGain=gain;avgLoss=loss;}else{avgGain=(gain+(13*avgGain))/14;avgLoss=(loss+(13*avgLoss))/14;}}const rsi=avgLoss===0?(avgGain===0?50:100):100-(100/(1+avgGain/avgLoss));let score=0;const reasons=[];if(fast.at(-1)>slow.at(-1)){score++;reasons.push("EMA 12 بالاتر از EMA 26 است");}else{score--;reasons.push("EMA 12 پایین‌تر از EMA 26 است");}if(hist.at(-1)>0){score++;reasons.push("شتاب MACD مثبت است");}else{score--;reasons.push("شتاب MACD منفی است");}if(rsi>=45&&rsi<=65){score++;reasons.push("RSI در محدوده میانه و نسبتاً سالم است");}else if(rsi>70){score--;reasons.push("RSI بالای 70 و احتمال داغ‌شدن حرکت");}else if(rsi<30){reasons.push("RSI زیر 30؛ احتمال اشباع فروش، اما نیازمند تأیید");}return {signal:score>=2?"BUY":score<=-2?"SELL":"HOLD",score,rsi:Number(rsi.toFixed(2)),ema_fast:Number(fast.at(-1).toFixed(8)),ema_slow:Number(slow.at(-1).toFixed(8)),macd_hist:Number(hist.at(-1).toFixed(8)),reasons};}
async function mapWithLimit(items,limit,worker){const results=new Array(items.length);let next=0;const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;try{results[index]=await worker(items[index]);}catch(error){results[index]={symbol:items[index],error:error.message||"Market data unavailable"};}}});await Promise.all(workers);return results;}
function runNativeBacktest(candles,feeRate=.001,slippageRate=.0005,positionFraction=.95,initialBalance=10000){if(candles.length<35)throw new Error("حداقل ۳۵ کندل معتبر برای بک‌تست لازم است.");const close=candles.map(c=>c[4]),open=candles.map(c=>c[1]),fast=emaValues(close,12),slow=emaValues(close,26);let cash=initialBalance,qty=0,entryCost=0,entryPrice=0,entryTime=0,entryFee=0,totalFees=0;const trades=[],equityCurve=[{time:Math.floor(candles[0][0]/1000),equity:initialBalance}];function closePosition(execution,time){const gross=qty*execution,exitFee=gross*feeRate,net=gross-exitFee,pnl=net-entryCost;cash+=net;totalFees+=exitFee;trades.push({entry_time:entryTime,exit_time:time,entry_price:Number(entryPrice.toFixed(8)),exit_price:Number(execution.toFixed(8)),amount:Number(qty.toFixed(10)),pnl:Number(pnl.toFixed(8)),pnl_pct:Number((pnl/entryCost*100).toFixed(4)),fees:Number((entryFee+exitFee).toFixed(8))});qty=0;entryCost=0;entryPrice=0;entryTime=0;entryFee=0;}for(let i=2;i<candles.length;i++){const bull=fast[i-2]<=slow[i-2]&&fast[i-1]>slow[i-1],bear=fast[i-2]>=slow[i-2]&&fast[i-1]<slow[i-1],time=Math.floor(candles[i][0]/1000);if(qty===0&&bull){const execution=open[i]*(1+slippageRate),allocation=cash*positionFraction;qty=allocation/(execution*(1+feeRate));entryCost=qty*execution*(1+feeRate);entryPrice=execution;entryTime=time;entryFee=qty*execution*feeRate;cash-=entryCost;totalFees+=entryFee;}else if(qty>0&&bear){closePosition(open[i]*(1-slippageRate),time);}equityCurve.push({time,equity:Number((cash+qty*close[i]*(1-feeRate)).toFixed(8))});}if(qty>0){closePosition(close.at(-1)*(1-slippageRate),Math.floor(candles.at(-1)[0]/1000));equityCurve.at(-1).equity=Number(cash.toFixed(8));}let peak=initialBalance,maxDrawdown=0;for(const point of equityCurve){peak=Math.max(peak,point.equity);if(peak>0)maxDrawdown=Math.max(maxDrawdown,(peak-point.equity)/peak);}const winners=trades.filter(t=>t.pnl>0),losers=trades.filter(t=>t.pnl<0),grossProfit=winners.reduce((a,t)=>a+t.pnl,0),grossLoss=-losers.reduce((a,t)=>a+t.pnl,0),benchmarkEntry=open[0]*(1+slippageRate),benchmarkQty=initialBalance/(benchmarkEntry*(1+feeRate)),benchmarkFinal=benchmarkQty*close.at(-1)*(1-slippageRate)*(1-feeRate);return {metrics:{initial_balance:Number(initialBalance.toFixed(2)),final_balance:Number(cash.toFixed(2)),net_profit:Number((cash-initialBalance).toFixed(2)),total_return_pct:Number(((cash/initialBalance-1)*100).toFixed(4)),trade_count:trades.length,win_rate_pct:trades.length?Number((winners.length/trades.length*100).toFixed(2)):0,profit_factor:grossLoss>0?Number((grossProfit/grossLoss).toFixed(4)):null,max_drawdown_pct:Number((maxDrawdown*100).toFixed(4)),expectancy:trades.length?Number((trades.reduce((a,t)=>a+t.pnl,0)/trades.length).toFixed(4)):0,gross_profit:Number(grossProfit.toFixed(2)),gross_loss:Number(grossLoss.toFixed(2)),fees_paid:Number(totalFees.toFixed(2)),buy_hold_return_pct:Number(((benchmarkFinal/initialBalance-1)*100).toFixed(4))},trades:trades.slice(-100),equity_curve:equityCurve.slice(-500),candles_used:candles.length};}
async function nativeApi(url){
 const parsed=new URL(url,location.href),path=parsed.pathname,tf=parsed.searchParams.get("timeframe")||"1h";
 if(!["1h","4h","1d"].includes(tf))throw new Error("بازه زمانی پشتیبانی نمی‌شود.");
 if(path==="/api/scan"){
  const symbols=(parsed.searchParams.get("symbols")||NATIVE_DEFAULT_SYMBOLS.join(",")).split(",").map(s=>s.trim().toUpperCase()).filter(Boolean);
  if(!symbols.length||symbols.length>30)throw new Error("فهرست نمادها معتبر نیست.");
  const results=await mapWithLimit(symbols,2,async symbol=>{
   const pair=symbol.replace("/",""),[ticker,c1,c4,c1d]=await Promise.all([
    publicMarketRequest("ticker/24hr",{symbol:pair}),
    fetchNativeCandles(symbol,"1h",120),
    fetchNativeCandles(symbol,"4h",90),
    fetchNativeCandles(symbol,"1d",60)
   ]);
   const a1=analyzeNativeCandles(c1),a4=analyzeNativeCandles(c4),ad=analyzeNativeCandles(c1d);
   const change=Number(ticker.priceChangePercent||0);
   const momentum=Math.max(-.3,Math.min(.3,change/20));
   const combined=a1.score*.25+a4.score*.35+ad.score*.4+momentum;
   const signal=combined>=1.15&&a4.score>=1&&ad.score>=1?"BUY":combined<=-1.15&&a4.score<=-1&&ad.score<=-1?"SELL":"HOLD";
   const scores={"1h":a1.score,"4h":a4.score,"1d":ad.score};
   const reasons=[...new Set([...(a1.reasons||[]),...(a4.reasons||[]),...(ad.reasons||[])])];
   return {
    symbol,price:Number(ticker.lastPrice),change_24h:change,volume_24h:Number(ticker.quoteVolume||0),
    rsi:a1.rsi,score:Number(combined.toFixed(2)),signal,timeframe_scores:scores,
    timeframe_alignment:Number([a1,a4,ad].filter(x=>x.score>0).length),
    reasons,history_candles:{ "1h":c1.length,"4h":c4.length,"1d":c1d.length }
   };
  });
  return {timeframe:tf,results,analysis_time:new Date().toISOString()};
 }
 if(path==="/api/candles"){
  const symbol=parsed.searchParams.get("symbol")||"BTC/USDT",limit=Number(parsed.searchParams.get("limit")||120);
  return {symbol,timeframe:tf,candles:await fetchNativeCandles(symbol,tf,limit)};
 }
 if(path==="/api/backtest"){
  const symbol=parsed.searchParams.get("symbol")||"BTC/USDT",limit=Number(parsed.searchParams.get("limit")||500),fee=Number(parsed.searchParams.get("fee_pct")||.1),slippage=Number(parsed.searchParams.get("slippage_pct")||.05),position=Number(parsed.searchParams.get("position_pct")||95);
  if(limit<100||limit>1000||fee<0||fee>2||slippage<0||slippage>1||position<5||position>100)throw new Error("تنظیمات بک‌تست خارج از محدوده مجاز است.");
  const candles=await fetchNativeCandles(symbol,tf,limit);
  return {symbol,timeframe:tf,config:{fee_pct:fee,slippage_pct:slippage,position_pct:position},...runNativeBacktest(candles,fee/100,slippage/100,position/100)};
 }
 throw new Error("درخواست در نسخه موبایل پشتیبانی نمی‌شود.");
}
async function api(url){if(IS_NATIVE_APP)return nativeApi(url);const r=await fetch(url);let d;try{d=await r.json();}catch{throw new Error("پاسخ نامعتبر از سرویس برنامه");}if(!r.ok)throw new Error(d.detail||"دریافت اطلاعات ناموفق بود");return d;}
const prices=()=>Object.fromEntries(state.rows.filter(x=>x.price>0).map(x=>[x.symbol,Number(x.price)]));
function metrics(){const px=prices();let value=0;for(const [s,p] of Object.entries(book.positions))value+=p.amount*(px[s]||p.lastPrice||p.avgPrice)*(1-PAPER_FEE_RATE);const equity=book.cash+value;return {px,value,equity,pnl:equity-book.startingCash-book.externalFlows};}
function renderProfile(){const n=book.profile.name||"معامله‌گر";$("welcomeName").textContent=n;$("accountName").textContent=n;$("accountEmail").textContent=book.profile.email||"پروفایل محلی";}
function renderPortfolio(){const m=metrics(),keys=Object.keys(book.positions),wins=book.closedTrades.filter(t=>t.pnl>0).length;$("equity").textContent="$"+money(m.equity);$("cash").textContent="$"+money(book.cash);$("totalPnl").textContent=(m.pnl>=0?"+$":"-$")+money(Math.abs(m.pnl));$("totalPnl").className=m.pnl>=0?"positive":"negative";$("pnlPercent").textContent=fa(book.startingCash?m.pnl/book.startingCash*100:0)+"٪ بازده";$("openPositions").textContent=fa(keys.length);$("practiceBalance").textContent="$"+money(book.cash);$("tradeCount").textContent=fa(book.history.filter(t=>t.side==="BUY"||t.side==="SELL").length);$("winCount").textContent=fa(wins);$("winRate").textContent=book.closedTrades.length?fa(wins/book.closedTrades.length*100)+"٪":"—";$("positionCount").textContent=fa(keys.length)+" موقعیت";
$("positions").innerHTML=keys.length?keys.map(s=>{const p=book.positions[s],price=m.px[s]||p.lastPrice||p.avgPrice,pnl=(price-p.avgPrice)*p.amount;return '<div class="position"><div><b>'+esc(s)+'</b><small>میانگین خرید: '+money(p.avgPrice)+'</small></div><div style="text-align:left"><b>'+money(p.amount)+' واحد</b><small class="'+(pnl>=0?"positive":"negative")+'">'+(pnl>=0?"+":"")+money(pnl)+' USDT</small></div></div>';}).join(""):'<div class="empty">هنوز موقعیت بازی نداری.</div>';
$("history").innerHTML=book.history.length?[...book.history].reverse().slice(0,10).map(t=>{const label=t.side==="BUY"?"خرید":t.side==="SELL"?"فروش":t.side==="DEMO_DEPOSIT"?"واریز مجازی":"برداشت مجازی";return '<div class="history-item"><div><b>'+label+' '+esc(t.symbol)+'</b><small>'+new Date(t.time).toLocaleString("fa-IR")+'</small></div><div style="text-align:left"><b>'+money(t.amount*t.price)+' USDT</b><small>'+((t.side==="BUY"||t.side==="SELL")?money(t.amount)+" × "+money(t.price)+(t.fee?" · کارمزد "+money(t.fee):""):"ثبت محلی")+'</small></div></div>';}).join(""):'<div class="empty">هنوز معامله‌ای ثبت نشده است.</div>';}
function signalText(signal){
 return signal==="BUY"?"بررسی ورود":signal==="SELL"?"روند نزولی":"فعلاً صبر";
}
function timeframeSummary(row){
 const scores=row.timeframe_scores||{};
 const label=(v)=>v>0?"مثبت":v<0?"منفی":"خنثی";
 return "۱س "+label(scores["1h"]||0)+" · ۴س "+label(scores["4h"]||0)+" · روزانه "+label(scores["1d"]||0);
}
function renderHomeOpportunities(){
 const host=$("homeOpportunities");
 if(!host)return;
 const valid=state.rows.filter(x=>!x.error);
 if(!valid.length){
  host.innerHTML='<div class="empty-state"><span class="empty-icon">⌁</span><b>در حال دریافت داده‌های بازار</b><small>قیمت و تاریخچه بازار پس از اتصال نمایش داده می‌شود.</small></div>';
  return;
 }
 const entries=valid.filter(x=>x.signal==="BUY").sort((a,b)=>b.score-a.score).slice(0,3);
 const heldSymbols=new Set(Object.keys(book.positions));
 const exits=valid.filter(x=>x.signal==="SELL"&&heldSymbols.has(x.symbol)).sort((a,b)=>a.score-b.score).slice(0,3);
 const cards=[];
 for(const x of entries){
  cards.push('<article class="opportunity-card entry"><div class="opportunity-top"><div class="opportunity-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>$'+money(x.price)+'</small></div></div><span class="opportunity-label">فرصت بالقوه ورود</span></div><div class="opportunity-bottom"><small>'+timeframeSummary(x)+'</small><span class="score-value">امتیاز +'+fa(x.score)+'</span></div><button class="text-action" type="button" data-open-symbol="'+esc(x.symbol)+'">بررسی جزئیات ←</button></article>');
 }
 for(const x of exits){
  cards.push('<article class="opportunity-card exit"><div class="opportunity-top"><div class="opportunity-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>$'+money(x.price)+'</small></div></div><span class="opportunity-label">بازبینی موقعیت</span></div><div class="opportunity-bottom"><small>'+timeframeSummary(x)+'</small><span class="score-value">امتیاز '+fa(x.score)+'</span></div><button class="text-action" type="button" data-open-symbol="'+esc(x.symbol)+'">بررسی جزئیات ←</button></article>');
 }
 if(!cards.length){
  const hasPositions=heldSymbols.size>0;
  host.innerHTML='<div class="empty-state"><span class="empty-icon">◌</span><b>فعلاً سیگنال هم‌جهت و قوی پیدا نشد</b><small>'+(hasPositions?"موقعیت‌های فعلی نیاز به هشدار خروج ندارند. ":"")+'بهتر است تا شکل‌گیری شرایط روشن‌تر، فقط بازار را زیر نظر بگیری.</small></div>';
 }else{
  host.innerHTML=cards.join("");
 }
 host.querySelectorAll("[data-open-symbol]").forEach(button=>button.addEventListener("click",()=>{
  navigateTab("markets");
  $("symbolFilter").value=button.dataset.openSymbol;
  renderMarket();
 }));
}
function renderMarket(){
 const q=$("symbolFilter").value.trim().toUpperCase();
 const rows=state.rows.filter(x=>!q||x.symbol.toUpperCase().includes(q));
 const host=$("marketRows");
 host.innerHTML=rows.length?rows.map(x=>{
  if(x.error)return '<article class="market-item"><div class="market-asset"><span class="coin-mark">!</span><div><b>'+esc(x.symbol)+'</b><small class="negative">'+esc(x.error)+'</small></div></div></article>';
  const change=Number(x.change_24h||0),signal=x.signal||"HOLD";
  const score=Number(x.score||0),summary=timeframeSummary(x);
  return '<article class="market-item"><div class="market-asset"><span class="coin-mark">'+esc(x.symbol.split("/")[0].slice(0,4))+'</span><div><b>'+esc(x.symbol)+'</b><small>RSI یک‌ساعته: '+(x.rsi??"—")+' · امتیاز '+(score>0?"+":"")+fa(score)+'</small></div></div><div class="market-price"><b>$'+money(x.price)+'</b><small class="'+(change>=0?"positive":"negative")+'">'+(change>0?"+":"")+change.toFixed(2)+'%</small></div><div class="market-bottom"><div class="market-analysis"><span class="signal '+esc(signal)+'">'+signalText(signal)+'</span><div>'+summary+'</div></div><div class="trade-buttons"><button data-side="buy" data-symbol="'+esc(x.symbol)+'">تمرین خرید</button><button data-side="sell" data-symbol="'+esc(x.symbol)+'">تمرین فروش</button></div></div></article>';
 }).join(""):'<div class="empty-state"><b>موردی پیدا نشد</b><small>عبارت جست‌وجو را تغییر بده یا بازار را دوباره اسکن کن.</small></div>';
 host.querySelectorAll("[data-side]").forEach(button=>button.addEventListener("click",()=>openTrade(button.dataset.side,button.dataset.symbol)));
}
function drawChart(candles){const host=$("priceChart");if(!window.LightweightCharts||!candles?.length){host.innerHTML='<div class="chart-placeholder">کتابخانه نمودار یا داده کندل در دسترس نیست.</div>';return;}host.innerHTML="";if(state.chart)state.chart.remove();state.chart=LightweightCharts.createChart(host,{width:host.clientWidth,height:220,layout:{background:{color:"transparent"},textColor:"#91a4ba"},grid:{vertLines:{color:"#1b2b3e"},horzLines:{color:"#1b2b3e"}},rightPriceScale:{borderColor:"#26394e"},timeScale:{borderColor:"#26394e",timeVisible:true}});const series=state.chart.addCandlestickSeries({upColor:"#47d6a0",downColor:"#ff7184",borderVisible:false,wickUpColor:"#47d6a0",wickDownColor:"#ff7184"});series.setData(candles.map(c=>({time:Math.floor(c[0]/1000),open:c[1],high:c[2],low:c[3],close:c[4]})));state.chart.timeScale().fitContent();if(window.ResizeObserver)new ResizeObserver(()=>state.chart?.applyOptions({width:host.clientWidth})).observe(host);}
function openTrade(side,symbol){const row=state.rows.find(x=>x.symbol===symbol);if(!row||row.error)return;state.trade={side,symbol};$("dialogTitle").textContent=(side==="buy"?"خرید آزمایشی ":"فروش آزمایشی ")+symbol;$("tradePrice").value=row.price;$("tradeAmount").value="";estimate();$("tradeDialog").showModal();}
function estimate(){const gross=Number($("tradePrice").value)*Number($("tradeAmount").value),fee=gross*PAPER_FEE_RATE;$("tradeEstimate").textContent="ارزش سفارش: $"+money(gross)+" · کارمزد تخمینی ۰٫۱٪: $"+money(fee);}
function executeTrade(){if(!state.trade)return;const {side,symbol}=state.trade,price=Number($("tradePrice").value),amount=Number($("tradeAmount").value);if(!Number.isFinite(price)||!Number.isFinite(amount)||price<=0||amount<=0){notify("قیمت و مقدار باید بزرگ‌تر از صفر باشند.");return;}const total=price*amount,fee=total*PAPER_FEE_RATE;let p=book.positions[symbol];if(side==="buy"){const debit=total+fee;if(debit>book.cash){notify("با احتساب کارمزد ۰٫۱٪، موجودی مجازی کافی نیست.");return;}if(!p)p=book.positions[symbol]={amount:0,avgPrice:0,lastPrice:price};const n=p.amount+amount;p.avgPrice=(p.avgPrice*p.amount+debit)/n;p.amount=n;p.lastPrice=price;book.cash-=debit;}else{if(!p||amount>p.amount+1e-10){notify("مقدار دارایی برای فروش کافی نیست.");return;}const pnl=(total-fee)-p.avgPrice*amount;book.closedTrades.push({symbol,pnl,amount,price,fee,time:new Date().toISOString()});p.amount-=amount;p.lastPrice=price;book.cash+=total-fee;if(p.amount<1e-10)delete book.positions[symbol];}book.history.push({side,symbol,price,amount,fee,time:new Date().toISOString()});book.history=book.history.slice(-200);book.closedTrades=book.closedTrades.slice(-500);save();renderPortfolio();$("tradeDialog").close();notify("معامله آزمایشی ثبت شد.");}
function openCash(action){state.cashAction=action;$("cashTitle").textContent=action==="deposit"?"واریز مجازی":"برداشت مجازی";$("cashAmount").value="";$("cashDialog").showModal();}
function executeCash(){const amount=Number($("cashAmount").value);if(!Number.isFinite(amount)||amount<=0){notify("مبلغ معتبر وارد کنید.");return;}if(state.cashAction==="withdraw"&&amount>book.cash){notify("موجودی آزاد کافی نیست.");return;}const deposit=state.cashAction==="deposit";book.cash+=deposit?amount:-amount;book.externalFlows+=deposit?amount:-amount;book.history.push({side:deposit?"DEMO_DEPOSIT":"DEMO_WITHDRAW",symbol:"USDT",price:1,amount,time:new Date().toISOString()});save();renderPortfolio();$("cashDialog").close();notify("موجودی مجازی تغییر کرد.");}
async function scan(silent=false){
 const button=$("scanBtn");
 if(button)button.disabled=true;
 $("scanStatus").textContent="در حال دریافت و مقایسه داده‌ها…";
 try{
  const tf=$("timeframe").value,d=await api("/api/scan?timeframe="+encodeURIComponent(tf));
  state.rows=d.results||[];
  renderMarket();renderHomeOpportunities();renderPortfolio();
  const btc=state.rows.find(x=>x.symbol==="BTC/USDT");
  if(btc&&!btc.error){
   $("btcPrice").textContent="$"+money(btc.price);
   $("btcChange").textContent=(btc.change_24h>=0?"+":"")+Number(btc.change_24h||0).toFixed(2)+"%";
   $("btcChange").className=Number(btc.change_24h)>=0?"positive":"negative";
   $("btcSignal").textContent=signalText(btc.signal);
   try{
    const candles=await api("/api/candles?symbol=BTC%2FUSDT&timeframe="+tf);
    drawChart(candles.candles);
    $("chartTimeframe").textContent=$("timeframe").selectedOptions[0].textContent;
   }catch(chartError){console.warn("BTC chart could not refresh",chartError);}
  }
  state.lastScanAt=Date.now();
  const stamp=new Date(state.lastScanAt).toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"});
  $("lastScanAt").textContent="آخرین به‌روزرسانی: "+stamp+" · خودکار هر ۵ دقیقه";
  const count=state.rows.filter(x=>!x.error).length;
  $("scanStatus").textContent=count+" رمزارز تحلیل شد";
  if(count&&!silent)notify("تحلیل بازار به‌روزرسانی شد.");
 }catch(error){
  $("scanStatus").textContent="اتصال به داده بازار ناموفق بود";
  if(!silent)notify(error.message||"دریافت داده بازار ناموفق بود.");
 }finally{
  if(button)button.disabled=false;
 }
}
async function runBacktest(){const button=$("backtestBtn");button.disabled=true;$("backtestStatus").textContent="دریافت تاریخچه و شبیه‌سازی معاملات…";$("backtestResults").innerHTML='<div class="chart-placeholder">در حال محاسبه…</div>';try{const symbol=$("backtestSymbol").value,tf=$("timeframe").value;const d=await api("/api/backtest?symbol="+encodeURIComponent(symbol)+"&timeframe="+encodeURIComponent(tf));const m=d.metrics;const val=(v)=>v===null?"—":Number(v).toFixed(2);$("backtestStatus").textContent=d.candles_used+" کندل تاریخی · کارمزد "+d.config.fee_pct+"٪ · لغزش "+d.config.slippage_pct+"٪";const pnlClass=m.net_profit>=0?"positive":"negative";const cells=[["بازده کل",val(m.total_return_pct)+"٪"],["سود/زیان خالص",(m.net_profit>=0?"+":"")+money(m.net_profit)+" USDT"],["تعداد معاملات",fa(m.trade_count)],["نرخ برد",val(m.win_rate_pct)+"٪"],["حداکثر افت سرمایه",val(m.max_drawdown_pct)+"٪"],["Profit Factor",m.profit_factor===null?"—":val(m.profit_factor)],["کارمزد پرداختی",money(m.fees_paid)+" USDT"],["بازده خرید و نگهداری",val(m.buy_hold_return_pct)+"٪"]];const trades=d.trades.length?'<div class="table-wrap backtest-trades"><table><thead><tr><th>ورود</th><th>خروج</th><th>قیمت ورود</th><th>قیمت خروج</th><th>سود/زیان</th></tr></thead><tbody>'+d.trades.slice(-12).reverse().map(t=>'<tr><td>'+new Date(t.entry_time*1000).toLocaleDateString("fa-IR")+'</td><td>'+new Date(t.exit_time*1000).toLocaleDateString("fa-IR")+'</td><td>'+money(t.entry_price)+'</td><td>'+money(t.exit_price)+'</td><td class="'+(t.pnl>=0?"positive":"negative")+'">'+(t.pnl>=0?"+":"")+money(t.pnl)+'</td></tr>').join("")+'</tbody></table></div>':'<div class="empty">در این بازه هیچ معامله‌ای بر اساس قوانین استراتژی ایجاد نشد.</div>';$("backtestResults").innerHTML='<div class="backtest-metrics">'+cells.map(([k,v])=>'<div class="backtest-metric"><small>'+k+'</small><b class="'+(k==="سود/زیان خالص"?pnlClass:"")+'">'+v+'</b></div>').join("")+'</div>'+trades;}catch(e){$("backtestStatus").textContent=e.message;$("backtestResults").innerHTML='<div class="empty negative">'+esc(e.message)+'</div>';}finally{button.disabled=false;}}
function exportBackup(){const payload={app:"MarketPilot Lab",backup_version:1,exported_at:new Date().toISOString(),data:book};const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="marketpilot-backup-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);notify("فایل پشتیبان ساخته شد.");}
function validateBackup(data){if(!data||data.app!=="MarketPilot Lab"||data.backup_version!==1||!data.data||data.data.version!==2)throw new Error("ساختار فایل پشتیبان معتبر نیست.");const d=data.data;if(!Number.isFinite(d.cash)||d.cash<0||!d.positions||!Array.isArray(d.history)||!Array.isArray(d.closedTrades))throw new Error("اطلاعات مالی داخل فایل معتبر نیست.");for(const [symbol,p] of Object.entries(d.positions)){if(!symbol||!p||!Number.isFinite(p.amount)||p.amount<=0||!Number.isFinite(p.avgPrice)||p.avgPrice<=0)throw new Error("اطلاعات یکی از موقعیت‌های باز نامعتبر است.");}if(!d.profile||typeof d.profile.name!=="string")throw new Error("پروفایل فایل معتبر نیست.");return d;}
async function importBackup(file){try{const data=JSON.parse(await file.text());const restored=validateBackup(data);if(!confirm("با بازیابی این فایل، اطلاعات تمرینی فعلی جایگزین می‌شوند. ادامه می‌دهید؟"))return;book=restored;save();renderProfile();renderPortfolio();notify("پشتیبان با موفقیت بازیابی شد.");}catch(e){notify(e.message||"خواندن فایل پشتیبان ناموفق بود.");}finally{$("backupFile").value="";}}
function configureCapital(){ $("capitalAmount").value=String(book.startingCash||INITIAL);$("capitalDialog").showModal();}
function confirmCapital(){const amount=Number($("capitalAmount").value);if(!Number.isFinite(amount)||amount<100||amount>100000000){notify("موجودی اولیه باید بین ۱۰۰ تا ۱۰۰٬۰۰۰٬۰۰۰ تتر باشد.");return;}if(!confirm("با تغییر سرمایه اولیه، همه معاملات و موقعیت‌های تمرینی فعلی پاک می‌شوند. ادامه می‌دهید؟"))return;const profile=book.profile;book=fresh();book.cash=amount;book.startingCash=amount;book.profile=profile;save();renderPortfolio();$("capitalDialog").close();notify("سرمایه تمرین تنظیم شد.");}
function editProfile(){$("profileName").value=book.profile.name||"";$("profileEmail").value=book.profile.email||"";$("profileDialog").showModal();}
$("exportBackupBtn").addEventListener("click",exportBackup);$("importBackupBtn").addEventListener("click",()=>$("backupFile").click());$("backupFile").addEventListener("change",e=>{const file=e.target.files?.[0];if(file)importBackup(file);});$("backtestBtn").addEventListener("click",runBacktest);$("confirmTrade").addEventListener("click",executeTrade);$("tradePrice").addEventListener("input",estimate);$("tradeAmount").addEventListener("input",estimate);$("scanBtn").addEventListener("click",scan);$("timeframe").addEventListener("change",scan);$("symbolFilter").addEventListener("input",renderMarket);$("accountBtn").addEventListener("click",editProfile);$("editProfileBtn").addEventListener("click",editProfile);
$("saveProfile").addEventListener("click",()=>{const name=$("profileName").value.trim();if(!name){notify("نام نمایشی را وارد کنید.");return;}book.profile={name,email:$("profileEmail").value.trim()};save();renderProfile();$("profileDialog").close();notify("پروفایل محلی ذخیره شد.");});
$("depositBtn").addEventListener("click",()=>openCash("deposit"));$("withdrawBtn").addEventListener("click",()=>openCash("withdraw"));$("confirmCash").addEventListener("click",executeCash);
$("capitalBtn").addEventListener("click",configureCapital);$("confirmCapital").addEventListener("click",confirmCapital);$("resetBtn").addEventListener("click",()=>{if(!confirm("موجودی و تمام معاملات تمرینی پاک و حساب به ۱۰٬۰۰۰ تتر بازگردانی شود؟"))return;const profile=book.profile;book=fresh();book.profile=profile;save();renderPortfolio();notify("تمرین از ابتدا آغاز شد.");});
function navigateTab(name){
 document.querySelectorAll(".view").forEach(view=>view.classList.toggle("active",view.dataset.page===name));
 document.querySelectorAll(".nav-item").forEach(button=>button.classList.toggle("active",button.dataset.tab===name));
 if(name==="portfolio")renderPortfolio();
 if(name==="markets")renderMarket();
 window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll(".nav-item,[data-tab]").forEach(button=>button.addEventListener("click",()=>navigateTab(button.dataset.tab)));
document.querySelectorAll('[data-action="scan"]').forEach(button=>button.addEventListener("click",()=>scan()));

if(state.refreshTimer)clearInterval(state.refreshTimer);
state.refreshTimer=setInterval(()=>{if(!document.hidden)scan(true);},300000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&state.lastScanAt&&Date.now()-state.lastScanAt>300000)scan(true);});
if("serviceWorker"in navigator&&location.protocol!=="file:")addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
renderProfile();renderPortfolio();renderHomeOpportunities();scan();