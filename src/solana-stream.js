import WebSocket from 'ws';
import { appendEvent } from './storage.js';
// Solana RPC logsSubscribe adapter. Default subscriptions watch common launch/pool programs.
export class SolanaStream {
  constructor({url,programIds=[],onStatus=()=>{},onEvent=()=>{}}){ this.url=url; this.programIds=programIds.length ? programIds : (process.env.SOLANA_PROGRAM_IDS||'').split(',').map(x=>x.trim()).filter(Boolean); this.onStatus=onStatus; this.onEvent=onEvent; this.ws=null; this.retry=3000; this.closed=false; this.subscriptions=0; }
  start(){ if(!this.url){this.onStatus('disabled: missing SOLANA_WS_URL');return;} if(!this.programIds.length){this.onStatus('disabled: set SOLANA_PROGRAM_IDS in .env');return;} this.connect(); }
  connect(){ if(this.closed)return; try{
    const ws=this.ws=new WebSocket(this.url); this.onStatus('connecting');
    ws.on('open',()=>{this.onStatus('subscribing');this.retry=3000;this.subscriptions=0;this.programIds.forEach((programId,i)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:i+1,method:'logsSubscribe',params:[{mentions:[programId]},{commitment:process.env.SOLANA_COMMITMENT||'confirmed'}]})));});
    ws.on('message',data=>{try{const m=JSON.parse(data.toString()); if(m.id && m.result!==undefined){this.subscriptions++;this.onStatus(`live (${this.subscriptions}/${this.programIds.length} subscriptions confirmed)`);return;} if(m.method==='logsNotification'){const v=m.params?.result?.value; const event={source:'solana-rpc-ws',signature:v?.signature,err:v?.err,logs:v?.logs||[],subscription:m.params?.subscription}; appendEvent(event);this.onEvent(event);}}catch(e){this.onStatus('message error: '+e.message);}});
    ws.on('close',()=>{this.onStatus('reconnecting');if(!this.closed)setTimeout(()=>this.connect(),this.retry);});
    ws.on('error',e=>{this.onStatus('socket error: '+(e?.message||'unknown'));try{ws.terminate();}catch{}});
  }catch(e){this.onStatus('error: '+e.message);if(!this.closed)setTimeout(()=>this.connect(),this.retry);} }
  stop(){this.closed=true;try{this.ws?.close();}catch{}}
}
