import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createValidationCourse,VALIDATION_STATIONS,LUNAR_STATIONS} from '../gorilla-lab/validation-course.js';
import {createLunarCourse} from '../gorilla-lab/lunar-course.js';
import {parseMap} from '../gorilla-lab/map-format.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const src=join(root,'gorilla-lab');
// Release labels and the report use the same release number as package.json.
const {version}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const [,minor,patch]=version.split('.');
const release='R'+minor+(patch==='0'?'':'.'+patch);
const out=process.argv[2]==='--out'&&process.argv[3]?resolve(process.argv[3]):root;
await mkdir(out,{recursive:true});
const pages=[['index.html','main.js'],['editor.html','editor.js'],['model-editor.html','model-editor.js']];
const editorShellCss=await readFile(join(src,'editor-shell.css'),'utf8');

for(const [page,entry] of pages){
  const html=await readFile(join(src,page),'utf8');
  const file=html.match(/<script[^>]*\bsrc="\.\/((?:game-lab|gorilla-editor|gorilla-model-editor)-r\d+\.js)"/)?.[1];
  if(!file)throw new Error('Bundle versionné introuvable dans '+page);
  await build({entryPoints:[join(src,entry)],outfile:join(out,file),bundle:true,format:'iife',target:'es2022',define:{__LAB_RELEASE__:JSON.stringify(release)},minify:true,legalComments:'inline',logLevel:'info'});
  // Match each published HTML page to the bundle from the same release in browser caches.
  // Inline editor-shell.css so built editor pages stay self-contained without extra root files.
  const versionedHtml=html.replaceAll('{{LAB_RELEASE}}',release)
    .replace('<link rel="stylesheet" href="./editor-shell.css">',()=>`<style data-editor-shell>\n${editorShellCss}\n</style>`)
    .replace('src="./'+file+'"','src="./'+file+'?v='+release+'"');
  await writeFile(join(out,page),versionedHtml);
}
await copyFile(join(src,'floor-plan.html'),join(out,'floor-plan.html'));
await writeFile(join(out,'Aqueduc_'+minor+'.gorilla.json'),JSON.stringify(parseMap(createValidationCourse())));
await writeFile(join(out,'Lune_'+minor+'.gorilla.json'),JSON.stringify(parseMap(createLunarCourse())));
const stations=[...VALIDATION_STATIONS,...LUNAR_STATIONS];
const testCount=stations.reduce((sum,station)=>sum+station.tests.length,0);
const checklist=['# Aqueduc et Lune '+release, '',
  testCount+' essais manuels. Coche une case après avoir observé le résultat attendu.',
  '', 'Ouvre Aqueduc dans le jeu. Au secteur 04, allume le terminal, puis choisis Transfert lunaire et valide. Tu peux aussi passer par le sas au belvédère.',
  '', 'Pour modifier les parcours, ouvre Aqueduc ou Lune dans lʼatelier, ou importe le fichier JSON correspondant.',
  '', 'Les essais qui demandent un casque ou des manettes doivent être réalisés en VR.',
  '', ...stations.flatMap(station=>[
    '## '+station.id+' · '+station.title, '', station.location, '',
    ...station.tests.map(test=>'- [ ] **'+test.id+'** '+test.action+' **Attendu.** '+test.expected), '',
  ])];
await writeFile(join(out,'Aqueduc_Lune_'+release+'_essais.md'),checklist.join('\n'));

