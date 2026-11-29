const prefix='gzip:';
const maxEncoded=16000;
const fragmentSize=3900;
// Derive the wire budget from the map format, including gzip and base64 overhead.
export const roomMapImportBytes=16_000_000;
const maxPayload=Math.ceil((roomMapImportBytes+Math.ceil(roomMapImportBytes/100)+1024)*4/3);
const maxFragments=Math.ceil(maxPayload/fragmentSize);
const compactPrefix='{"gorillaMedia":1,';
const mediaRef='$gorillaMedia';
const isMedia=value=>typeof value==='string'&&value.length>=256&&
  /^data:(?:image|audio)\/[a-z0-9.+-]+;base64,/i.test(value.slice(0,96));

export function bytesFromBase64(value){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(value);
  const binary=atob(value),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
export function bytesToBase64(bytes){
  if(bytes.toBase64)return bytes.toBase64();
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  return btoa(binary);
}

function packMapMedia(map){
  const seen=new Set(),ids=new Map(),media=[];
  const original=JSON.stringify(map,(_key,value)=>{
    if(isMedia(value)){
      if(seen.has(value)&&!ids.has(value)){ids.set(value,media.length);media.push(value);}
      seen.add(value);
    }
    return value;
  });
  if(!media.length)return {original,compact:null};
  const packed=JSON.stringify(map,(_key,value)=>ids.has(value)?{[mediaRef]:ids.get(value)}:value);
  return {original,compact:compactPrefix+'"media":'+JSON.stringify(media)+',"map":'+packed+'}'};
}

export async function encodeRoomMapLink(map,forRoom=false,deduplicate=true){
  const {original,compact}=deduplicate?packMapMedia(map):{original:JSON.stringify(map),compact:null};
  const source=new Blob([original]);
  if(source.size>roomMapImportBytes)return null;
  const document=compact?new Blob([compact]):source;
  const stream=document.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  if(bytes.length>(forRoom?maxPayload:maxEncoded)*3/4)return null;
  const payload=bytesToBase64(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return prefix+payload;
}
export function isEncodedRoomMap(source){return source.startsWith(prefix);}
async function readRoomMapText(source,maxBytes,signal){
  signal?.throwIfAborted();
  const payload=source.slice(prefix.length);
  if(!payload.length||payload.length>maxPayload||!/^[0-9a-z_-]+$/i.test(payload))
    throw Error('Lien de carte invalide.');
  const data=bytesFromBase64(payload.replaceAll('-','+').replaceAll('_','/'));
  const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,sourceText='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(signal?.aborted){await reader.cancel();signal.throwIfAborted();}
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>maxBytes){await reader.cancel();throw Error('Carte du salon trop lourde.');}
      sourceText+=decoder.decode(value,{stream:true});
    }
    return sourceText+decoder.decode();
  }finally{reader.releaseLock();}
}

function unpackMapMedia(document,textLength,maxBytes){
  const {media,map}=document;
  if(!Array.isArray(media)||!media.length||!media.every(isMedia)||!map||typeof map!=='object')throw Error('Médias de carte invalides.');
  let expanded=textLength-media.reduce((sum,source)=>sum+source.length,0);
  function visit(value){
    if(!value||typeof value!=='object')return value;
    if(!Array.isArray(value)&&Object.hasOwn(value,mediaRef)){
      const index=value[mediaRef];
      if(Object.keys(value).length!==1||!Number.isInteger(index)||!Object.hasOwn(media,index))
        throw Error('Référence de média invalide.');
      expanded+=media[index].length;
      if(expanded>maxBytes)throw Error('Carte du salon trop lourde.');
      return media[index];
    }
    for(const key of Object.keys(value))value[key]=visit(value[key]);
    return value;
  }
  return visit(map);
}
export async function decodeRoomMapDocument(source,maxBytes=roomMapImportBytes,signal){
  const text=await readRoomMapText(source,maxBytes,signal);
  const document=JSON.parse(text);
  return text.startsWith(compactPrefix)?unpackMapMedia(document,text.length,maxBytes):document;
}
export async function decodeRoomMapLink(source,maxBytes=roomMapImportBytes,signal){
  const text=await readRoomMapText(source,maxBytes,signal);
  if(!text.startsWith(compactPrefix))return text;
  return JSON.stringify(unpackMapMedia(JSON.parse(text),text.length,maxBytes));
}

export function splitRoomMap(source){
  if(!source?.startsWith(prefix)||source.length<=4096)return null;
  const payload=source.slice(prefix.length),total=Math.ceil(payload.length/fragmentSize);
  if(total>maxFragments)return null;
  return Array.from({length:total},(_,index)=>'part:'+index+':'+total+':'+payload.slice(index*fragmentSize,(index+1)*fragmentSize));
}

export function receiveMapFragment(frame,transfer){
  const match=/^part:(\d{1,5}):(\d{1,5}):([\w-]+)$/.exec(frame);
  if(!match)return null;
  const [,i,n,payload]=match,index=Number(i),total=Number(n);
  if(total<2||total>maxFragments||index>=total||payload.length>fragmentSize||index<total-1&&payload.length!==fragmentSize)return null;
  if(transfer.total!==total){transfer.total=total;transfer.fragments=new Map();}
  if(transfer.fragments.has(index))return null;
  transfer.firstAt??=performance.now();
  transfer.lastAt=performance.now();
  transfer.fragments.set(index,payload);
  if(transfer.fragments.size!==total)return null;
  return prefix+Array.from({length:total},(_,j)=>transfer.fragments.get(j)).join('');
}
