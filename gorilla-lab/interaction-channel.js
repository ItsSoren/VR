export function normalizeInteractionChannel(value){
  if(typeof value!=='string')return '';
  const channel=value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)?channel:'';
}
