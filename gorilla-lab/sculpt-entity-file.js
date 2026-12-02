import {normalizeSculpt} from './sculpt-format.js';

const format='gorilla-lab-entity',version=1;
export const maxEntityFileBytes=8_000_000;

export function readSculptEntityFile(value){
  if(value?.format!==format||value.version!==version)throw Error('Fichier d’entité Gorilla Lab non reconnu.');
  const sculpt=normalizeSculpt(value.sculpt);
  if(!sculpt)throw Error('Le maillage de cette entité est invalide.');
  const name=typeof value.name==='string'?value.name.trim().slice(0,64):'';
  return {name:name||'Ma créature',sculpt};
}

export function writeSculptEntityFile(entry){
  return {format,version,...readSculptEntityFile({format,version,...entry})};
}
